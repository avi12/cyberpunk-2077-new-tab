using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;

namespace CyberpunkJourneys;

/// <summary>
/// The resident app. Holding presence is the whole of it - the host answers Edge for exactly as long
/// as this runs - and the tray icon is how a person sees that and ends it.
///
/// One process, one hidden window and one right-click menu, where the Node app it replaces was a
/// script driving a separate view over a line protocol. The window is never shown: it exists because
/// the shell delivers the icon's clicks as window messages, and because a menu needs a window to
/// belong to.
///
/// Static throughout, because there is exactly one tray and the shell calls back into it through a
/// plain function pointer. An object here would only be a second name for this module, reached
/// through a static field pointing at itself.
/// </summary>
internal static class Tray
{
    const string WindowClassName = "CyberpunkJourneysTray";

    const string AuthorUrl = "https://avi12.com";

    /// <summary>Where Windows keeps the switch for a package's startup task, which is not this app's to hold.</summary>
    const string WindowsStartupSettings = "ms-settings:startupapps";

    /// <summary>The message the shell sends this window when the icon is clicked.</summary>
    const uint TrayCallback = Interop.WmApp + 1;

    /// <summary>Posted to the window when the stop arrives on the presence thread instead of the mouse.</summary>
    const uint QuitRequest = Interop.WmApp + 2;

    /// <summary>Posted when the update check, which runs on a timer's thread, has found a newer build.</summary>
    const uint UpdateFound = Interop.WmApp + 3;

    /// <summary>
    /// How often the package is asked whether it has been updated underneath this app. A browser
    /// checks its extensions about this often and for the same reason: an update nobody is waiting
    /// for should cost nothing and be noticed anyway.
    /// </summary>
    static readonly TimeSpan UpdateCheckEvery = TimeSpan.FromHours(6);

    /// <summary>
    /// The first check is not at startup. A package that has just handed over is answering its own
    /// question, and a machine that has just been switched on has better things to do.
    /// </summary>
    static readonly TimeSpan FirstUpdateCheckAfter = TimeSpan.FromMinutes(2);

    const uint IconId = 1;

    static class Item
    {
        public const nuint Status = 1;
        public const nuint Reconnect = 2;
        public const nuint Logs = 3;
        public const nuint Startup = 4;
        public const nuint Author = 5;
        public const nuint Quit = 6;
        public const nuint Version = 7;
        public const nuint Profiles = 8;
    }

    /// <summary>Registered by name, so the shell can tell this app to put its icon back.</summary>
    static uint taskbarCreated;

    static nint window;

    static nint icon;

    static Timer? updateTimer;

    /// <summary>
    /// Watching the profiles for as long as the app runs, for one job: putting the stored choice back
    /// in step when the profile it names is deleted or has its journeys turned off. The menu does not
    /// need watching - it is built when it opens, so it is never stale when anybody can see it - but
    /// a choice pointing at a profile that is gone would otherwise sit in the file until somebody
    /// happened to open the picker.
    /// </summary>
    static ProfileWatch? profileWatch;

    /// <summary>
    /// Read once and then remembered. The menu asks for it every time it opens, and the only thing
    /// that moves it while the app is running is the app itself - so it is written back here rather
    /// than read out of the registry again.
    /// </summary>
    static bool isStartingWithWindows;

    /// <summary>
    /// Starts the resident app and does not return until it is stopped, whether the reader quit it
    /// from the menu or `stop` asked it to over the presence pipe.
    ///
    /// A second copy starting is an ordinary thing for a person to do - launching the app twice - and
    /// is not worth a second icon, so it simply ends.
    /// </summary>
    public static unsafe int Run()
    {
        if (!Presence.Hold(RequestQuit))
        {
            return 0;
        }

        Log.Write($"tray started - {Identity.AppName} {Identity.Version}");

        taskbarCreated = Interop.RegisterWindowMessageW(Interop.TaskbarCreatedMessage);
        window = CreateHiddenWindow();
        isStartingWithWindows = Startup.IsEnabled;
        icon = LoadIcon();
        AddIcon();
        ConnectIfNeeded();
        WatchForUpdates();
        profileWatch = ProfileWatch.Start(() => ProfileChoice.Settle(EdgeProfiles.WithJourneys()));

        while (Interop.GetMessageW(out var message, 0, 0, 0) > 0)
        {
            Interop.TranslateMessage(ref message);
            Interop.DispatchMessageW(ref message);
        }

        Log.Write("tray stopped");

        return 0;
    }

    /// <summary>
    /// Starting the app is the whole of setting it up. Bought from the Store nobody has run an
    /// installer, and sitting in the tray while Edge has never heard of the app is a feature that
    /// looks broken - so the first thing it does once its icon is up is make sure Edge can find it.
    /// A copy that is already connected writes nothing and says nothing, which is every start after
    /// the first.
    ///
    /// Both outcomes are shown rather than only written down. This runs once, on the first launch
    /// after a purchase, and it is the one moment a reader finds out whether what they paid for is
    /// working - a failure they never see is a failure they cannot act on.
    /// </summary>
    static void ConnectIfNeeded()
    {
        if (Install.Read().IsInstalled)
        {
            return;
        }

        try
        {
            Log.Write($"connected to Edge on startup - {Install.Perform([]).HostEntry}");
            Notify("Connected to Edge", "open a new tab - it fills itself in within a few seconds");
        }
        catch (Exception error)
        {
            Log.Write($"could not connect to Edge on startup - {error.Message}");
            Notify("Could not connect to Edge", error.Message);
        }
    }

    /// <summary>
    /// A stop arrives on the presence thread, and a window belongs to the thread that made it - so
    /// the quit is posted back to that thread rather than done where the news happened to arrive.
    /// </summary>
    static void RequestQuit() => Interop.PostMessageW(window, QuitRequest, 0, 0);

    static unsafe nint CreateHiddenWindow()
    {
        var instance = Interop.GetModuleHandleW(null);
        var windowClass = new Interop.WindowClass
        {
            lpfnWndProc = (nint)(delegate* unmanaged[Stdcall]<nint, uint, nint, nint, nint>)&WindowProcedure,
            hInstance = instance,
            lpszClassName = WindowClassName
        };
        Interop.RegisterClassW(ref windowClass);

        // Never shown, and never given a size: it is an address for messages, not a window anybody
        // is meant to find.
        return Interop.CreateWindowExW(0, WindowClassName, null, 0, 0, 0, 0, 0, 0, 0, instance, 0);
    }

    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvStdcall)])]
    static nint WindowProcedure(nint window, uint message, nint wParam, nint lParam)
    {
        if (message == taskbarCreated)
        {
            // Explorer restarted and took every icon with it, so this one goes back.
            AddIcon();

            return 0;
        }

        if (message == QuitRequest || message == Interop.WmClose)
        {
            Quit();

            return 0;
        }

        if (message == UpdateFound)
        {
            // Started, not awaited: what it starts is the launcher, and the launcher stops this.
            Runtime.TakeOverFromPackage();

            return 0;
        }

        if (message == TrayCallback && IsMenuGesture((uint)lParam))
        {
            ShowMenu();

            return 0;
        }

        if (message == TrayCallback && IsOpenGesture((uint)lParam))
        {
            OpenProfiles();

            return 0;
        }

        if (message == Interop.WmDestroy)
        {
            Interop.PostQuitMessage(0);

            return 0;
        }

        return Interop.DefWindowProcW(window, message, wParam, lParam);
    }

    /// <summary>
    /// The right button is the menu, which is where everything the app can do is listed.
    ///
    /// It used to be both buttons, because a left click on an icon with nothing else to do should
    /// still do something. There is something now - the profile picker - and it is what a left click
    /// opens. That is also the only arrangement in which a double click can mean anything: a menu is
    /// modal, so a single click that opened one would swallow the second click before it arrived.
    /// </summary>
    static bool IsMenuGesture(uint mouseMessage) =>
        mouseMessage is Interop.WmRightButtonUp or Interop.WmContextMenu;

    /// <summary>
    /// Either kind of left click. Both are answered, rather than only the double, because a single
    /// click on a tray icon is what most people try first - and the picker refuses to open twice, so
    /// the two clicks of a double are one window either way.
    /// </summary>
    static bool IsOpenGesture(uint mouseMessage) =>
        mouseMessage is Interop.WmLeftButtonUp or Interop.WmLeftButtonDoubleClick;

    static void ShowMenu()
    {
        var menu = Interop.CreatePopupMenu();
        // Asked for when somebody is about to read the answer, rather than on a clock nobody watches.
        Interop.AppendMenuW(menu, Interop.MfString | Interop.MfGrayed, Item.Status, StatusLine());
        Interop.AppendMenuW(menu, Interop.MfSeparator, 0, null);
        Interop.AppendMenuW(menu, Interop.MfString, Item.Reconnect, "Reconnect to Edge");
        AppendProfilesItem(menu);
        Interop.AppendMenuW(menu, Interop.MfString, Item.Logs, "Open logs");
        AppendStartupItem(menu);
        Interop.AppendMenuW(menu, Interop.MfSeparator, 0, null);
        // Grey, like the status above it: both are the menu answering a question rather than offering
        // an action, and there is nothing for a press on either of them to do.
        Interop.AppendMenuW(menu, Interop.MfString | Interop.MfGrayed, Item.Version, $"Version: {Identity.Version}");
        Interop.AppendMenuW(menu, Interop.MfString, Item.Author, "Author: Avi");
        Interop.AppendMenuW(menu, Interop.MfSeparator, 0, null);
        Interop.AppendMenuW(menu, Interop.MfString, Item.Quit, "Quit");

        // The menu is dismissed by clicking away from it, and only a foreground window's menu is -
        // without this it would sit there after the reader had moved on.
        Interop.SetForegroundWindow(window);
        Interop.GetCursorPos(out var cursor);
        var picked = Interop.TrackPopupMenu(
            menu,
            Interop.TpmRightButton | Interop.TpmReturnCommand,
            cursor.x,
            cursor.y,
            0,
            window,
            0
        );
        Interop.DestroyMenu(menu);
        Interop.PostMessageW(window, 0, 0, 0);

        Act((nuint)picked);
    }

    /// <summary>
    /// Packaged, Windows starts the app at login and owns the switch for it, so the item opens that
    /// rather than claiming a tick it cannot read or offering one it cannot untick. Unpackaged there
    /// is no startup task and the `Run` key is the whole of it, so it is the checkbox it looks like.
    /// </summary>
    static void AppendStartupItem(nint menu)
    {
        if (Startup.IsManagedByWindows)
        {
            Interop.AppendMenuW(menu, Interop.MfString, Item.Startup, "Start with Windows…");

            return;
        }

        Interop.AppendMenuW(
            menu,
            Interop.MfString | (isStartingWithWindows ? Interop.MfChecked : 0),
            Item.Startup,
            "Start with Windows"
        );
    }

    /// <summary>
    /// Always a row, and greyed with the reason where there is nothing to choose. Hiding it would be
    /// tidier and worse: a reader who has seen the picker once and cannot find it again learns
    /// nothing from an item that is not there, and learns the whole answer from one that is there and
    /// says why it is off.
    ///
    /// Asked every time the menu opens, like the status line above it: profiles are made and deleted
    /// in another program, and the answer is one directory listing.
    /// </summary>
    static void AppendProfilesItem(nint menu)
    {
        if (IsProfileChoiceOffered)
        {
            Interop.AppendMenuW(menu, Interop.MfString, Item.Profiles, "Open");

            return;
        }

        Interop.AppendMenuW(
            menu,
            Interop.MfString | Interop.MfGrayed,
            Item.Profiles,
            "Open - only one Edge profile has Copilot Journeys"
        );
    }

    /// <summary>Whether there is more than one profile to read, which is the whole of having a choice.</summary>
    static bool IsProfileChoiceOffered => EdgeProfiles.IsChoosable(EdgeProfiles.WithJourneys());

    /// <summary>
    /// A separate process, because this one has no WinUI in it and cannot grow any: a message loop
    /// that is already running cannot be handed to `Application.Start`. It is also what keeps the
    /// resident app small - the window's framework is started when a window is wanted and goes when
    /// it closes.
    ///
    /// Nothing to choose is said here rather than in a window that would open only to say it. The
    /// menu already says the same thing in a greyed row; this is the answer to the click that does
    /// not go through the menu.
    /// </summary>
    static void OpenProfiles()
    {
        if (!IsProfileChoiceOffered)
        {
            Notify(
                "Nothing to choose",
                "Only one Edge profile has Copilot Journeys turned on, so that is the one the new tab reads"
            );

            return;
        }

        OpenInShell(Command.Profiles, Environment.ProcessPath ?? "");
    }

    static void Act(nuint item)
    {
        switch (item)
        {
            case Item.Reconnect:
                Reconnect();

                break;
            case Item.Profiles:
                OpenProfiles();

                break;
            case Item.Logs:
                OpenLogs();

                break;
            case Item.Startup:
                ToggleStartup();

                break;
            case Item.Author:
                OpenInShell(AuthorUrl);

                break;
            case Item.Quit:
                Quit();

                break;
        }
    }

    static void Quit()
    {
        updateTimer?.Dispose();
        profileWatch?.Dispose();
        Presence.Release();
        RemoveIcon();
        Interop.DestroyWindow(window);
    }

    /// <summary>
    /// The update loop, and the whole of it: ask the package what version it holds, and if that is
    /// not this one, hand back to it. The reader is told nothing and asked nothing - the icon goes
    /// and comes back, which is what an extension updating under a browser looks like too.
    ///
    /// Only a packaged app has anything to check: a copy run out of a checkout is the newest build
    /// there is by definition.
    /// </summary>
    static void WatchForUpdates()
    {
        if (!Install.IsPackaged)
        {
            return;
        }

        updateTimer = new Timer(_ => CheckForUpdate(), null, FirstUpdateCheckAfter, UpdateCheckEvery);
    }

    /// <summary>
    /// Runs on the timer's own thread, so what it finds is posted to the window rather than acted on
    /// where it was found - starting a process that will stop this one is the message loop's business.
    /// </summary>
    static void CheckForUpdate()
    {
        var installed = Runtime.InstalledVersion();
        if (installed.Length == 0 || installed == Identity.Version)
        {
            return;
        }

        Interop.PostMessageW(window, UpdateFound, 0, 0);
    }

    /// <summary>
    /// What `status` prints, in one line. Which manifest Edge points at only says anything when it is
    /// not this app's, so it is shown when it is the difference and left out when it is not.
    /// </summary>
    static string StatusLine()
    {
        var state = Install.Read();
        if (state.IsInstalled)
        {
            return "connected to Edge";
        }

        return state.RegisteredManifestPath.Length == 0
            ? "not connected to Edge - nothing is registered"
            : $"not connected to Edge - Edge points at {state.RegisteredManifestPath}";
    }

    /// <summary>
    /// The same work the package's reconnect entry point does, and for the same reason: an update
    /// moves the app, and the executable Edge was pointed at no longer points anywhere.
    /// </summary>
    static void Reconnect()
    {
        try
        {
            var installed = Install.Perform([]);
            Log.Write($"reconnected to Edge - {installed.HostEntry}");
            Notify("Reconnected to Edge", "an open new tab picks it up within a few seconds");
        }
        catch (Exception error)
        {
            Log.Write($"could not reconnect - {error.Message}");
            Notify("Could not reconnect", error.Message);
        }
    }

    static void ToggleStartup()
    {
        if (Startup.IsManagedByWindows)
        {
            OpenInShell(WindowsStartupSettings);

            return;
        }

        try
        {
            isStartingWithWindows = Startup.Set(!isStartingWithWindows);
            Log.Write($"start with Windows is {(isStartingWithWindows ? "on" : "off")}");
        }
        catch (Exception error)
        {
            Log.Write($"could not change start with Windows - {error.Message}");
            Notify("Could not change that", error.Message);
        }
    }

    static void OpenLogs()
    {
        if (File.Exists(Log.FilePath))
        {
            OpenInShell($"/select,\"{Log.FilePath}\"", "explorer.exe");

            return;
        }

        var folder = Path.GetDirectoryName(Log.FilePath);
        if (Directory.Exists(folder))
        {
            OpenInShell(folder!);

            return;
        }

        Notify("No logs yet", $"nothing has been written to {Log.FilePath}");
    }

    /// <summary>
    /// Handing a file, a folder or a link to the shell, which is the one thing that knows what opens
    /// it. Nothing here is waited on or believed in: something the shell will not open is a line in
    /// the log, never an app that fell over.
    /// </summary>
    static void OpenInShell(string target, string? through = null)
    {
        try
        {
            var start = through is null
                ? new ProcessStartInfo(target) { UseShellExecute = true }
                : new ProcessStartInfo(through, target) { UseShellExecute = false, CreateNoWindow = true };
            Process.Start(start);
        }
        catch (Exception error)
        {
            Log.Write($"could not open {target} - {error.Message}");
        }
    }

    static void AddIcon()
    {
        var data = IconData(Interop.NifIcon | Interop.NifMessage | Interop.NifTip);
        data.hIcon = icon;
        // The name the app was bought under, not the one it is typed as - and the version has a menu
        // row of its own now, so the tip is only ever asked "what is this icon".
        data.szTip = Identity.DisplayName;
        data.uCallbackMessage = TrayCallback;
        Interop.Shell_NotifyIconW(Interop.NimAdd, ref data);
    }

    static void RemoveIcon()
    {
        var data = IconData(0);
        Interop.Shell_NotifyIconW(Interop.NimDelete, ref data);
    }

    static void Notify(string title, string body)
    {
        var data = IconData(Interop.NifInfo);
        data.szInfoTitle = title;
        data.szInfo = body;
        Interop.Shell_NotifyIconW(Interop.NimModify, ref data);
    }

    static Interop.NotifyIconData IconData(uint flags) => new()
    {
        cbSize = Marshal.SizeOf<Interop.NotifyIconData>(),
        hWnd = window,
        uID = IconId,
        uFlags = flags,
        szTip = "",
        szInfo = "",
        szInfoTitle = ""
    };

    /// <summary>
    /// The app's own icon, taken out of the executable the build put it in. A missing one is a stock
    /// icon rather than an app that will not start: an icon is how the reader finds it, not what
    /// makes it work.
    /// </summary>
    static nint LoadIcon()
    {
        var extracted = Interop.ExtractIconW(Interop.GetModuleHandleW(null), Environment.ProcessPath ?? "", 0);

        return extracted == 0 || extracted == 1 ? Interop.LoadIconW(0, 32512) : extracted;
    }
}
