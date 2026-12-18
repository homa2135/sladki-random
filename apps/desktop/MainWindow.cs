using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace SweetClient;

internal sealed class MainWindow : Window
{
    readonly Settings cfg = Settings.Load();
    readonly Transport link = new();
    readonly Overlay overlay;
    readonly StackPanel root = new() { Margin = new Thickness(16) };
    readonly TextBox address = new(),
                     code = new() { MaxLength = 10, CharacterCasing = CharacterCasing.Upper };
    readonly TextBlock status = new(), team = new(), details = new(), ability = new();
    readonly Button arm = new(), attack = new();
    readonly DispatcherTimer countdown = new() { Interval = TimeSpan.FromSeconds(1) };
    readonly Dictionary<Guid, long> played = new();
    readonly Dictionary<int, string> heroNames, itemNames;
    readonly Forms.NotifyIcon tray = new();
    Hotkeys? keys;
    bool localArm, serverConsent, remoteArmed, binding, exiting;
    string friend = "", friendName = "";
    long cooldownUntil, localReceiveAfter;
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    static SolidColorBrush Ink(byte r, byte g, byte b) => new(Color.FromRgb(r, g, b));
    internal MainWindow()
    {
        using var data = JsonDocument.Parse(
            Assembly.GetExecutingAssembly().GetManifestResourceStream("SweetClient.game.json")!);
        heroNames = data.RootElement.GetProperty("heroes").EnumerateArray().ToDictionary(
            x => x.GetProperty("id").GetInt32(), x => x.GetProperty("name").GetString()!);
        itemNames = data.RootElement.GetProperty("items").EnumerateArray().ToDictionary(
            x => x.GetProperty("id").GetInt32(), x => x.GetProperty("ru").GetString()!);
        Title = "Sweet Client";
        Width = 430;
        Height = 690;
        MinWidth = 360;
        MinHeight = 420;
        Background = Ink(24, 22, 22);
        Foreground = Brushes.WhiteSmoke;
        FontFamily = new FontFamily("Segoe UI");
        FontSize = 14;
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        overlay = new Overlay(cfg);
        Heading("Sweet Client", 30);
        Line("Совместные испытания · версия 2.1.0");
        Label("Сервер комнаты");
        address.Text = cfg.Address;
        address.ToolTip = "https://party.example.org/api/party";
        root.Children.Add(address);
        Label("Одноразовый код с сайта");
        root.Children.Add(code);
        Button("Подключить устройство", async () =>
                                        {
                                            if (binding)
                                                return;
                                            if (link.Member != "")
                                            {
                                                status.Text = "Сначала отвяжите текущее устройство.";
                                                return;
                                            }
                                            binding = true;
                                            cfg.Address = address.Text.Trim();
                                            cfg.Save();
                                            status.Text = "Подключаемся…";
                                            try
                                            {
                                                await link.Connect(cfg.Address,
                                                                   code.Text.Trim().ToUpperInvariant());
                                            }
                                            catch (Exception e)
                                            {
                                                status.Text = e.Message;
                                            }
                                            finally
                                            {
                                                binding = false;
                                            }
                                        });
        root.Children.Add(status);
        root.Children.Add(team);
        details.TextWrapping = TextWrapping.Wrap;
        var inventory =
            new Expander { Header = "Результаты рандома", Content = details, Foreground = Brushes.Wheat };
        root.Children.Add(inventory);
        Heading("Баратрум на разгоне", 23);
        root.Children.Add(ability);
        arm.Click += async (_, _) =>
        {
            if (localArm)
            {
                await Panic();
                return;
            }
            if (!cfg.Charge || keys == null || !keysReady)
            {
                status.Text = "Включите эффект и назначьте свободные клавиши.";
                return;
            }
            localArm = true;
            if (!await Tell("challenge.consent", new { enabled = true }) ||
                !await Tell("client.arm", new { enabled = true, minInterval = cfg.Interval }))
                localArm = false;
            Refresh();
        };
        StyleButton(arm);
        root.Children.Add(arm);
        attack.Click += async (_, _) => await Fire();
        StyleButton(attack);
        root.Children.Add(attack);
        Button("Проверить разгон на демосцене",
               () =>
               {
                   overlay.Play(true,
                                ok => status.Text = ok ? "Проверка завершена." : "Проверка остановлена.");
                   return Task.CompletedTask;
               });
        Button("Аварийно отключить эффекты", Panic);
        var settings = new StackPanel { Margin = new Thickness(4) };
        var config = new Expander { Header = "Оверлей, звук и горячие клавиши", Foreground = Brushes.Wheat,
                                    Content = settings };
        root.Children.Add(config);
        var charge = new CheckBox { Content = "Разрешить Баратрума на устройстве", IsChecked = cfg.Charge,
                                    Foreground = Brushes.WhiteSmoke };
        charge.Click += async (_, _) =>
        {
            cfg.Charge = charge.IsChecked == true;
            if (!cfg.Charge)
                await Panic();
            cfg.Save();
        };
        settings.Children.Add(charge);
        Slider(settings, "Громкость", 0, 1, cfg.Volume, v => cfg.Volume = v);
        Slider(settings, "Точка удара по горизонтали", .1, .9, cfg.X, v => cfg.X = v);
        Slider(settings, "Точка удара по вертикали", .1, .9, cfg.Y, v => cfg.Y = v);
        Select(settings, "Качество", new[] { "Минимальное", "Стандартное", "Высокое" }, cfg.Quality,
               i => cfg.Quality = i);
        Select(settings, "Монитор", Forms.Screen.AllScreens.Select(s => s.DeviceName).ToArray(), cfg.Monitor,
               i => cfg.Monitor = i);
        Select(settings, "HUD", new[] { "Скрыт", "Справа сверху", "Слева сверху" }, cfg.Hud,
               i =>
               {
                   cfg.Hud = i;
                   Refresh();
               });
        var intervals = new[] { 5, 10, 30, 60, 90, 120, 300 };
        Select(settings, "Минимальный интервал между эффектами", intervals.Select(i => i + " с").ToArray(),
               Math.Max(0, Array.IndexOf(intervals, cfg.Interval)),
               i =>
               {
                   cfg.Interval = intervals[i];
                   if (localArm)
                       _ = Tell("client.arm", new { enabled = true, minInterval = cfg.Interval });
               });
        var options = Enumerable.Range(1, 11).Select(i => "F" + i).ToArray();
        Select(settings, "Отправка", options, cfg.SendKey - 1,
               i => ChangeKeys(i + 1, cfg.MenuKey, cfg.PanicKey));
        Select(settings, "Меню", options, cfg.MenuKey - 1, i => ChangeKeys(cfg.SendKey, i + 1, cfg.PanicKey));
        Select(settings, "Аварийное отключение", options, cfg.PanicKey - 1,
               i => ChangeKeys(cfg.SendKey, cfg.MenuKey, i + 1));
        Button("Отвязать устройство", async () =>
                                      {
                                          await Panic();
                                          await Tell("client.unpair", new {});
                                          link.Stop();
                                      });
        Line("Для игры выберите оконный режим без рамок. Проверьте видимость и звук на демосцене.");
        link.Message += Handle;
        link.Status += s => status.Text = s;
        link.Disconnected += () =>
        {
            localArm = false;
            serverConsent = false;
            remoteArmed = false;
            friend = "";
            team.Text = "";
            details.Text = "";
            overlay.Stop();
            Refresh();
        };
        countdown.Tick += (_, _) => Refresh();
        SourceInitialized += (_, _) =>
        {
            keys = new Hotkeys(this, Hotkey);
            ChangeKeys(cfg.SendKey, cfg.MenuKey, cfg.PanicKey);
        };
        tray.Icon = new System.Drawing.Icon(GameAssets.Open("sweet.ico"));
        tray.Text = "Sweet Client";
        tray.Visible = true;
        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("Открыть", null, (_, _) => ShowMenu());
        menu.Items.Add("Остановить эффекты", null, async (_, _) => await Panic());
        menu.Items.Add("Выйти", null, (_, _) => Close());
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_, _) => ShowMenu();
        StateChanged += (_, _) =>
        {
            if (WindowState == WindowState.Minimized)
                Hide();
        };
        Closed += (_, _) =>
        {
            exiting = true;
            countdown.Stop();
            keys?.Dispose();
            link.Dispose();
            overlay.Stop();
            overlay.Close();
            tray.Visible = false;
            tray.Dispose();
            cfg.Save();
        };
        status.Text = "Введите адрес и код из своей комнаты.";
        Refresh();
    }
    internal async Task NetworkSmoke(string address, string pairing)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || !uri.IsLoopback || uri.Scheme != "http")
            throw new ArgumentException("Local HTTP smoke server required");
        var connection = link.Connect(address, pairing);
        async Task Until(Func<bool> ok)
        {
            var end = DateTime.UtcNow.AddSeconds(12);
            while (!ok())
            {
                if (DateTime.UtcNow > end || connection.IsCompleted)
                    throw new TimeoutException(status.Text);
                await Task.Delay(35);
            }
        }
        await Until(() => link.Member != "" && friend != "");
        if (!keysReady)
            throw new Exception("Global shortcut registration failed");
        arm.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Button.ClickEvent));
        await Until(() => serverConsent && remoteArmed);
        Hotkey(1);
        await Until(() => overlay.Busy);
        await Until(() => !overlay.Busy);
        Hotkey(3);
        if (localArm || overlay.Busy)
            throw new Exception("Emergency shortcut failed");
        await Task.Delay(200);
        await Tell("client.unpair", new {});
        await Task.Delay(200);
    }
    bool keysReady;
    void ChangeKeys(int send, int menu, int panic)
    {
        cfg.SendKey = send;
        cfg.MenuKey = menu;
        cfg.PanicKey = panic;
        keysReady = keys?.Set(send, menu, panic) == true;
        if (!keysReady)
        {
            _ = Panic();
            status.Text = "Сочетание занято или повторяется. Назначьте три свободные клавиши.";
        }
        cfg.Save();
        Refresh();
    }
    void ShowMenu()
    {
        Show();
        WindowState = WindowState.Normal;
        Activate();
    }
    async void Hotkey(int id)
    {
        if (id == 1)
            await Fire();
        else if (id == 2)
        {
            if (IsVisible)
                Hide();
            else
                ShowMenu();
        }
        else
            await Panic();
    }
    async Task Panic()
    {
        localArm = false;
        serverConsent = false;
        overlay.Stop();
        overlay.UpdateHud("");
        Refresh();
        if (link.Member != "")
        {
            await Tell("client.arm", new { enabled = false, minInterval = cfg.Interval });
            await Tell("challenge.consent", new { enabled = false });
        }
    }
    async Task<bool> Tell(string type, object data)
    {
        try
        {
            await link.Send(type, data);
            return true;
        }
        catch
        {
            status.Text = "Нет подключения к комнате.";
            return false;
        }
    }
    async Task Fire()
    {
        if (!serverConsent || !remoteArmed || friend == "" || cooldownUntil > Now)
        {
            status.Text = "Отправка сейчас недоступна.";
            return;
        }
        status.Text = "Запрос отправлен…";
        await Tell("debuff.send", new { target = friend, effect = "charge" });
    }
    void Refresh()
    {
        if (exiting)
            return;
        long remaining = Math.Max(0, (cooldownUntil - Now + 999) / 1000);
        arm.Content = localArm ? "Приостановить получение" : "Активировать испытания";
        arm.IsEnabled = link.Member != "";
        attack.Content = remaining > 0 ? $"Перезарядка · {remaining} с" : $"Отправить другу · F{cfg.SendKey}";
        attack.IsEnabled = serverConsent && remoteArmed && friend != "" && remaining == 0;
        ability.Text = link.Member == "" ? "Демосцена доступна без комнаты"
                       : localArm        ? "Получение включено"
                                         : "Получение выключено";
        if (remaining > 0 && link.Member != "")
            countdown.Start();
        else
            countdown.Stop();
        overlay.UpdateHud(localArm && friend != ""
                              ? $"{friendName} · {(remaining>0?remaining+" с":"Разгон")} · F{cfg.SendKey}"
                              : "");
    }
    void Handle(JsonElement msg)
    {
        var kind = msg.GetProperty("type").GetString();
        var d = msg.GetProperty("data");
        if (kind == "client.pending")
        {
            status.Text = "Подтвердите устройство в браузере.";
            return;
        }
        if (kind == "error")
        {
            status.Text = d.GetProperty("message").GetString();
            return;
        }
        if (kind == "session.ok")
        {
            status.Text = "Подключено · " + link.Room;
            code.Clear();
            return;
        }
        if (kind == "party.state")
        {
            var people = d.GetProperty("members").EnumerateArray().ToArray();
            var own = people.FirstOrDefault(u => u.GetProperty("id").GetString() == link.Member);
            if (own.ValueKind != JsonValueKind.Object)
                return;
            serverConsent = own.GetProperty("consent").GetBoolean();
            if (!serverConsent && localArm)
            {
                localArm = false;
                overlay.Stop();
            }
            var other = people.FirstOrDefault(u => u.GetProperty("id").GetString() != link.Member);
            long next = own.GetProperty("nextSend").GetInt64();
            if (other.ValueKind == JsonValueKind.Object)
            {
                friend = other.GetProperty("id").GetString()!;
                friendName = other.GetProperty("nickname").GetString()!;
                remoteArmed = other.GetProperty("armed").GetBoolean() &&
                              other.GetProperty("client").GetBoolean() &&
                              other.GetProperty("consent").GetBoolean();
                next = Math.Max(next, other.GetProperty("nextReceive").GetInt64());
            }
            else
            {
                friend = "";
                remoteArmed = false;
            }
            cooldownUntil = next;
            team.Text = string.Join("  ·  ", people.Select(u => u.GetProperty("nickname").GetString()));
            details.Text = string.Join(
                "\n",
                people.Select(
                    u => u.GetProperty("nickname").GetString() + " · " +
                         heroNames.GetValueOrDefault(u.GetProperty("hero").GetInt32(), "Герой не выбран") +
                         " · поз. " + u.GetProperty("role").GetInt32() + "\n" +
                         string.Join(", ", u.GetProperty("build").EnumerateArray().Select(
                                               i => itemNames.GetValueOrDefault(i.GetInt32(), "—")))));
            var history = d.GetProperty("history").EnumerateArray().LastOrDefault();
            if (history.ValueKind == JsonValueKind.Object)
                status.Text = "Баратрум · " + (history.GetProperty("status").GetString() switch {
                                  "accepted" => "сервер принял", "received" => "доставлено",
                                  "completed" => "анимация завершена",
                                  _ => history.GetProperty("reason").GetString()
                              });
            Refresh();
            return;
        }
        if (kind != "debuff.received" || d.GetProperty("effect").GetString() != "charge" ||
            !Guid.TryParse(d.GetProperty("event").GetString(), out var id))
            return;
        long now = Now, expires = d.GetProperty("expires").GetInt64();
        foreach (var old in played.Where(k => k.Value < now).Select(k => k.Key).ToArray())
            played.Remove(old);
        if (played.ContainsKey(id))
            return;
        played[id] = now + 30000;
        if (expires < now || expires > now + 7000 || d.GetProperty("to").GetString() != link.Member ||
            d.GetProperty("from").GetString() != friend || !localArm || !serverConsent || !cfg.Charge ||
            overlay.Busy || now < localReceiveAfter)
        {
            _ = Tell("debuff.status", new { @event = id, status = "rejected" });
            return;
        }
        localReceiveAfter = now + cfg.Interval * 1000;
        _ = Tell("debuff.status", new { @event = id, status = "received" });
        overlay.Play(false, ok =>
                            {
                                if (!exiting)
                                    _ = Tell("debuff.status",
                                             new { @event = id, status = ok ? "completed" : "rejected" });
                            });
    }
    void Label(string s) => Line(s);
    void Line(string s)
    {
        root.Children.Add(new TextBlock { Text = s, Foreground = Brushes.Silver,
                                          TextWrapping = TextWrapping.Wrap,
                                          Margin = new Thickness(0, 5, 0, 3) });
    }
    void Heading(string s, int size) =>
        root.Children.Add(new TextBlock { Text = s, FontSize = size, FontWeight = FontWeights.Bold,
                                          Foreground = Brushes.Wheat, Margin = new Thickness(0, 8, 0, 3) });
    static void StyleButton(Button b)
    {
        b.Background = Ink(111, 47, 40);
        b.Foreground = Brushes.WhiteSmoke;
        b.BorderBrush = Ink(158, 82, 65);
        b.Padding = new Thickness(10, 6, 10, 6);
        b.Margin = new Thickness(0, 4, 0, 0);
    }
    void Button(string text, Func<Task> action)
    {
        var b = new Button { Content = text };
        StyleButton(b);
        b.Click += async (_, _) => await action();
        root.Children.Add(b);
    }
    void Select(StackPanel parent, string title, string[] values, int chosen, Action<int> change)
    {
        parent.Children.Add(new TextBlock { Text = title });
        var c = new ComboBox { ItemsSource = values, SelectedIndex = Math.Clamp(chosen, 0, values.Length - 1),
                               Margin = new Thickness(0, 2, 0, 6) };
        c.SelectionChanged += (_, _) =>
        {
            change(c.SelectedIndex);
            cfg.Save();
        };
        parent.Children.Add(c);
    }
    void Slider(StackPanel parent, string title, double min, double max, double value, Action<double> change)
    {
        parent.Children.Add(new TextBlock { Text = title });
        var s = new Slider { Minimum = min, Maximum = max, Value = value };
        s.ValueChanged += (_, _) => change(s.Value);
        parent.Children.Add(s);
    }
}
