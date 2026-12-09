using System;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace SweetClient;

internal sealed class Transport : IDisposable
{
    internal event Action<JsonElement>? Message;
    internal event Action<string>? Status;
    internal event Action? Disconnected;
    internal string Member { get; private set; } = "";
    internal string Room { get; private set; } = "";
    string token = "";
    ClientWebSocket? ws;
    readonly SemaphoreSlim writer = new(1, 1);
    CancellationTokenSource? life;
    public static bool Allowed(Uri u) => u.IsAbsoluteUri
                                         && u.UserInfo == "" && u.Fragment == "" && u.Query == "" &&
                                         (u.Scheme == "wss" || u.Scheme == "ws" && u.IsLoopback);
    internal async Task Connect(string address, string code)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || !Allowed(uri))
            throw new ArgumentException("Для публичного сервера нужен адрес wss://.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[A-Z2-9]{10}$"))
            throw new ArgumentException("Введите одноразовый код из 10 знаков.");
        Stop();
        var run = new CancellationTokenSource();
        life = run;
        var backoff = 1;
        while (!run.IsCancellationRequested)
        {
            using var socket = new ClientWebSocket();
            ws = socket;
            try
            {
                using var connect = CancellationTokenSource.CreateLinkedTokenSource(run.Token);
                connect.CancelAfter(TimeSpan.FromSeconds(10));
                await socket.ConnectAsync(uri, connect.Token);
                await Send(token == "" ? "client.claim" : "session.resume",
                           token == "" ? (object) new { code } : new { token });
                while (!run.IsCancellationRequested)
                {
                    using var stream = new MemoryStream();
                    WebSocketReceiveResult part;
                    var buffer = new byte[8192];
                    do
                    {
                        part = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), run.Token);
                        if (part.MessageType != WebSocketMessageType.Text ||
                            stream.Length + part.Count > 131072)
                            throw new IOException("Соединение закрыто.");
                        stream.Write(buffer, 0, part.Count);
                    } while (!part.EndOfMessage);
                    using var doc =
                        JsonDocument.Parse(stream.ToArray(), new JsonDocumentOptions { MaxDepth = 20 });
                    var msg = doc.RootElement;
                    if (msg.GetProperty("v").GetInt32() != 1 ||
                        !Guid.TryParse(msg.GetProperty("id").GetString(), out _))
                        continue;
                    var kind = msg.GetProperty("type").GetString();
                    var data = msg.GetProperty("data");
                    if (kind == "session.ok")
                    {
                        var newRoom = msg.GetProperty("room").GetString() ?? "";
                        var newMember = msg.GetProperty("member").GetString() ?? "";
                        if (!Guid.TryParse(newMember, out _) ||
                            !System.Text.RegularExpressions.Regex.IsMatch(newRoom, "^[A-Z2-9]{6}$"))
                            throw new IOException("Некорректная сессия.");
                        if (data.TryGetProperty("token", out var t))
                            token = t.GetString() ?? "";
                        if (!System.Text.RegularExpressions.Regex.IsMatch(token, "^[A-Za-z0-9_-]{43}$"))
                            throw new IOException("Некорректная сессия.");
                        Member = newMember;
                        Room = newRoom;
                        backoff = 1;
                    }
                    else if (kind == "session.ended")
                    {
                        Status?.Invoke(data.GetProperty("reason").GetString() ?? "Сессия завершена.");
                        Stop();
                        return;
                    }
                    else if (kind == "error" && token == "")
                    {
                        Status?.Invoke(data.GetProperty("message").GetString() ?? "Ошибка привязки.");
                        return;
                    }
                    else if (token != "" && (msg.GetProperty("member").GetString() != Member ||
                                             msg.GetProperty("room").GetString() != Room))
                        continue;
                    Message?.Invoke(msg.Clone());
                }
            }
            catch (Exception) when (!run.IsCancellationRequested)
            {
                Status?.Invoke(token == "" ? "Нет связи с сервером. Проверьте адрес и код."
                                           : "Связь потеряна · переподключение");
            }
            catch (OperationCanceledException)
            {
                return;
            }
            finally
            {
                if (life == run)
                {
                    ws = null;
                    Disconnected?.Invoke();
                }
            }
            if (token == "" || run.IsCancellationRequested)
                return;
            try
            {
                await Task.Delay(backoff * 1000, run.Token);
            }
            catch (OperationCanceledException)
            {
                return;
            }
            backoff = Math.Min(15, backoff * 2);
        }
    }
    internal async Task Send(string type, object data)
    {
        var socket = ws;
        if (socket?.State != WebSocketState.Open)
            throw new IOException("Сервер недоступен.");
        var payload = JsonSerializer.SerializeToUtf8Bytes(
            new { v = 1, id = Guid.NewGuid(), type, room = Room, member = Member,
                  at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), data });
        await writer.WaitAsync();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(4));
            await socket.SendAsync(new ArraySegment<byte>(payload), WebSocketMessageType.Text, true,
                                   timeout.Token);
        }
        finally
        {
            writer.Release();
        }
    }
    internal void Stop()
    {
        life?.Cancel();
        ws?.Abort();
        ws = null;
        token = "";
        Member = "";
        Room = "";
        Disconnected?.Invoke();
    }
    public void Dispose() => Stop();
}
