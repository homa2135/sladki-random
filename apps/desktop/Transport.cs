using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace SweetClient;

/** HTTP long-polling transport; no WebSocket or persistent socket is required. */
internal sealed class Transport : IDisposable
{
    internal event Action<JsonElement>? Message;
    internal event Action<string>? Status;
    internal event Action? Disconnected;
    internal string Member { get; private set; } = "";
    internal string Room { get; private set; } = "";
    readonly HttpClient http = new();
    readonly SemaphoreSlim writer = new(1, 1);
    readonly SynchronizationContext? ui = SynchronizationContext.Current;
    readonly object sync = new();
    readonly HashSet<string> handled = new();
    readonly Queue<string> handledOrder = new();
    CancellationTokenSource? life;
    Uri endpoint = new("https://example.org/api/party");
    string token = "", client = Guid.NewGuid().ToString(), pairingCode = "";
    long cursor, revision;
    bool claimStarted;
    volatile bool disposed;

    void Raise(Action action)
    {
        // HttpClient continuations are thread-pool threads; WPF controls are not.
        if (ui == null || SynchronizationContext.Current == ui)
        {
            if (!disposed) action();
            return;
        }
        ui.Post(_ => { if (!disposed) action(); }, null);
    }

    internal Transport()
    {
        http.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "SweetClient/2.1");
    }

    public static bool Allowed(Uri u) => u.IsAbsoluteUri && u.UserInfo == "" && u.Fragment == "" && u.Query == "" &&
        (u.Scheme == "https" || u.Scheme == "wss" ||
         (u.Scheme == "http" || u.Scheme == "ws") && u.IsLoopback);

    static Uri Normalize(Uri uri)
    {
        var builder = new UriBuilder(uri);
        if (builder.Scheme == "wss") builder.Scheme = "https";
        if (builder.Scheme == "ws") builder.Scheme = "http";
        var path = builder.Path.TrimEnd('/');
        if (path.EndsWith("/party", StringComparison.OrdinalIgnoreCase) &&
            !path.EndsWith("/api/party", StringComparison.OrdinalIgnoreCase))
            path = path[..^6] + "/api/party";
        if (path == "") path = "/api/party";
        if (!path.EndsWith("/api/party", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Адрес должен оканчиваться на /api/party.");
        builder.Path = path;
        return builder.Uri;
    }

    internal async Task Connect(string address, string code)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || !Allowed(uri))
            throw new ArgumentException("Для публичного сервера нужен HTTPS-адрес.");
        endpoint = Normalize(uri);
        if (!Regex.IsMatch(code, "^[A-Z2-9]{10}$"))
            throw new ArgumentException("Введите одноразовый код из 10 знаков.");
        Stop();
        pairingCode = code;
        client = Guid.NewGuid().ToString();
        var run = new CancellationTokenSource();
        life = run;
        var backoff = 1;
        try
        {
            while (!run.IsCancellationRequested)
            {
                try
                {
                    if (!claimStarted)
                    {
                        await Send("client.claim", new { code = pairingCode });
                        claimStarted = true;
                    }
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(run.Token);
                    timeout.CancelAfter(TimeSpan.FromSeconds(25));
                    var payload = new Dictionary<string, object> {
                        ["v"] = 2, ["client"] = client, ["cursor"] = cursor, ["revision"] = revision,
                        ["room"] = Room, ["member"] = Member,
                        ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                    };
                    // optional() in protocol v2 means an omitted property, not JSON null.
                    if (token != "") payload["token"] = token;
                    var reply = await Post("/poll", payload, timeout.Token);
                    if (!ReadReply(reply))
                    {
                        Stop();
                        return;
                    }
                    backoff = 1;
                    if (token != "") Raise(() => Status?.Invoke("На связи"));
                }
                catch (OperationCanceledException) when (run.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception e)
                {
                    if (run.IsCancellationRequested) return;
                    if (e is HttpRequestException httpError &&
                        httpError.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized or
                        HttpStatusCode.Forbidden or HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed or
                        HttpStatusCode.Gone or HttpStatusCode.UnsupportedMediaType)
                    {
                        var terminal = token == "" ? "Нет связи с сервером. Проверьте адрес и код."
                                                   : "Сессия истекла. Подключите устройство снова.";
                        Raise(() => Status?.Invoke(terminal));
                        Stop();
                        return;
                    }
                    var transient = token == "" ? "Нет связи с сервером. Проверьте адрес и код."
                                               : "Связь потеряна · переподключение";
                    Raise(() => Disconnected?.Invoke());
                    Raise(() => Status?.Invoke(transient));
                }
                try { await Task.Delay(backoff * 1000, run.Token); }
                catch (OperationCanceledException) { return; }
                backoff = Math.Min(15, backoff * 2);
            }
        }
        finally
        {
            if (life == run) Raise(() => Disconnected?.Invoke());
        }
    }

    async Task<JsonElement> Post(string path, object payload, CancellationToken cancellation)
    {
        using var content = new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(payload));
        content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        using var response = await http.PostAsync(endpoint.ToString().TrimEnd('/') + path, content, cancellation);
        var text = await response.Content.ReadAsStringAsync(cancellation);
        if (!response.IsSuccessStatusCode)
        {
            var message = "HTTP " + (int)response.StatusCode;
            try
            {
                using var errorDocument = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 20 });
                if (errorDocument.RootElement.TryGetProperty("error", out var error) &&
                    error.TryGetProperty("message", out var value))
                    message = value.GetString() ?? message;
            }
            catch (JsonException)
            {
                // Proxy errors are often HTML or empty; retain the HTTP status.
            }
            throw new HttpRequestException(message, null, response.StatusCode);
        }
        using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 20 });
        return document.RootElement.Clone();
    }

    bool ReadReply(JsonElement reply)
    {
        // Polls and UI commands can complete concurrently; replay state is shared.
        lock (sync)
        {
            if (reply.GetProperty("v").GetInt32() != 2) throw new IOException("Несовместимый сервер.");
            cursor = Math.Max(cursor, reply.GetProperty("cursor").GetInt64());
            foreach (var message in reply.GetProperty("messages").EnumerateArray())
            {
                if (message.GetProperty("v").GetInt32() != 2 ||
                    !Guid.TryParse(message.GetProperty("id").GetString(), out _)) continue;
                var id = message.GetProperty("id").GetString()!;
                if (handled.Contains(id)) continue;
                handled.Add(id);
                handledOrder.Enqueue(id);
                if (handledOrder.Count > 256) handled.Remove(handledOrder.Dequeue());
                if (!ReadMessage(message)) return false;
            }
            return true;
        }
    }

    bool ReadMessage(JsonElement msg)
    {
        var kind = msg.GetProperty("type").GetString();
        var data = msg.GetProperty("data");
        if (kind == "session.ok")
        {
            var newRoom = msg.GetProperty("room").GetString() ?? "";
            var newMember = msg.GetProperty("member").GetString() ?? "";
            if (!Guid.TryParse(newMember, out _) || !Regex.IsMatch(newRoom, "^[A-Z2-9]{6}$"))
                throw new IOException("Некорректная сессия.");
            if (data.TryGetProperty("token", out var tokenValue)) token = tokenValue.GetString() ?? "";
            if (!Regex.IsMatch(token, "^[A-Za-z0-9_-]{43}$"))
                throw new IOException("Некорректная сессия.");
            Member = newMember;
            Room = newRoom;
        }
        else if (kind == "session.ended")
        {
            var reason = data.GetProperty("reason").GetString() ?? "Сессия завершена.";
            Raise(() => Status?.Invoke(reason));
            return false;
        }
        else if (kind == "error" && token == "")
        {
            var error = data.GetProperty("message").GetString() ?? "Ошибка привязки.";
            Raise(() => Status?.Invoke(error));
            return false;
        }
        else if (token != "" && (msg.GetProperty("member").GetString() != Member ||
                                 msg.GetProperty("room").GetString() != Room))
            return true;
        if (kind == "party.state" && data.TryGetProperty("revision", out var revisionValue))
            revision = revisionValue.GetInt64();
        var copy = msg.Clone();
        Raise(() => Message?.Invoke(copy));
        return true;
    }

    internal async Task Send(string type, object data)
    {
        var run = life;
        if (run == null || run.IsCancellationRequested || type != "client.claim" && token == "")
            throw new IOException("Сервер недоступен.");
        await writer.WaitAsync();
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(run.Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            var payload = new Dictionary<string, object> {
                ["client"] = client, ["cursor"] = cursor, ["revision"] = revision,
                ["command"] = new {
                    v = 2, id = Guid.NewGuid(), type, room = Room, member = Member,
                    at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), data,
                },
            };
            if (token != "") payload["token"] = token;
            var reply = await Post("/command", payload, timeout.Token);
            if (!ReadReply(reply)) Stop();
        }
        finally { writer.Release(); }
    }

    internal void Stop()
    {
        CancellationTokenSource? previous;
        lock (sync)
        {
            previous = life;
            life = null;
            token = "";
            Member = "";
            Room = "";
            pairingCode = "";
            claimStarted = false;
            cursor = 0;
            revision = 0;
            handled.Clear();
            handledOrder.Clear();
        }
        previous?.Cancel();
        Raise(() => Disconnected?.Invoke());
    }

    public void Dispose()
    {
        Stop();
        disposed = true;
        http.Dispose();
        writer.Dispose();
    }
}
