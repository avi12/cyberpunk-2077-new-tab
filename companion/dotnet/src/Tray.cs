using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace CyberpunkJourneys;

/// <summary>
/// The resident app. Holding presence is the whole of it - the host answers Edge for exactly as long
/// as this runs - and the tray icon is how a person sees that and ends it.
///
/// One process, one hidden window and one right-click menu, where the Node app it replaces was a
/// script driving a separate view over a line protocol. The window is never shown: it exists because
/// the shell delivers the icon's clicks as window messages, and because a menu needs a window to
/// belong to.
/// </summary>
internal sealed class Tray
{
    const string WindowClassName = "CyberpunkJourneysTray";

    const string AuthorUrl = "https://avi12.com";

    /// <summary>The message the shell sends this window when the icon is clicked.</summary>
    const uint TrayCallback = Interop.WmApp + 1;

    /// <summary>Posted to the window when the stop arrives on the presence thread instead of the mouse.</summary>
    const uint QuitRequest = Interop.WmApp + 2;

    const uint IconId = 1;

    static class Item
    {
        public const nuint Status = 1;
        public const nuint Reconnect = 2;
        public const nuint Logs = 3;
        public const nuint Startup = 4;
        public const nuint Author = 5;
        public const nuint Quit = 6;
    }

    /// <summary>
    /// The one instance, reachable from the window procedure - which the shell calls, so it is a
    /// static function pointer rather than something an object can be handed to.
    /// </summary>
    static Tray? current;

    /// <summary>Registered by name, so the shell can tell this app to put its icon back.</summary>
    static uint taskbarCreated;

    readonly PresenceHold presence;

    readonly nint window;

    nint icon;

    /// <summary>
    /// Read once and then remembered. The menu asks for it every time it opens, and the only thing
    /// that moves it while the app is running is the app itself - so it is written back here rather
    /// than read out of the registry again.
    /// </summary>
    bool isStartingWithWindows;

    Tray(PresenceHold presence, nint window)
    {
        this.presence = presence;
        this.window = window;
        isStartingWithWindows = Startup.IsEnabled;
        icon = LoadIcon();
        AddIcon();
    }

    /// <summary>
    /// Starts the resident app and does not return until it is stopped, whether the reader quit it
    /// from the menu or `stop` asked it to over the presence pipe.
    ///
    /// A second copy starting is an ordinary thing for a person to do - launching the app twice - and
    /// is not worth a second icon, so it simply ends.
    /// </summary>
    public static unsafe int Run()
    {
        var presence = Presence.Hold(RequestQuit);
        if (!presence.IsHeld)
        {
            return 0;
        }

        Log.Write($"tray started - {Identity.AppName} {Identity.Version}");
        ConnectIfNeeded();

        taskbarCreated = Interop.RegisterWindowMessageW(Interop.TaskbarCreatedMessage);
        var window = CreateHiddenWindow();
        current = new Tray(presence, window);

        while (Interop.GetMessageW(out var message, 0, 0, 0) > 0)
        {
            Interop.TranslateMessage(ref message);
            Interop.DispatchMessageW(ref message);
        }

        Log.Write("tray stopped");

        return 0;
    }

    /// <summary>
    /// Starting the app is the whole of setting it up. Installed from the Store nobody has run an
    /// installer, and sitting in the tray while Edge has never heard of the app is a feature that
    /// looks broken - so the first thing it does is make sure Edge can find it. A copy that is
    /// already connected writes nothing.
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
        }
        catch (Exception error)
        {
            Log.Write($"could not connect to Edge on startup - {error.Message}");
        }
    }

    /// <summary>
    /// A stop arrives on the presence thread, and a window belongs to the thread that made it - so
    /// the quit is posted back to that thread rather than done where the news happened to arrive.
    /// </summary>
    static void RequestQuit() =>
        Interop.PostMessageW(current?.window ?? 0, QuitRequest, 0, 0);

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
            current?.AddIcon();

            return 0;
        }

        if (message == QuitRequest || message == Interop.WmClose)
        {
            current?.Quit();

            return 0;
        }

        if (message == TrayCallback && IsMenuGesture((uint)lParam))
        {
            current?.ShowMenu();

            return 0;
        }

        if (message == Interop.WmDestroy)
        {
            Interop.PostQuitMessage(0);

            return 0;
        }

        return Interop.DefWindowProcW(window, message, wParam, lParam);
    }

    /// <summary>Both buttons open the menu: a left click on a tray icon with nothing else to do should do something.</summary>
    static bool IsMenuGesture(uint mouseMessage) =>
        mouseMessage is Interop.WmRightButtonUp or Interop.WmContextMenu or Interop.WmLeftButtonUp;

    void ShowMenu()
    {
        var menu = Interop.CreatePopupMenu();
        // Asked for when somebody is about to read the answer, rather than on a clock nobody watches.
        Interop.AppendMenuW(menu, Interop.MfString | Interop.MfGrayed, Item.Status, StatusLine());
        Interop.AppendMenuW(menu, Interop.MfSeparator, 0, null);
        Interop.AppendMenuW(menu, Interop.MfString, Item.Reconnect, "Reconnect to Edge");
        Interop.AppendMenuW(menu, Interop.MfString, Item.Logs, "Open logs");
        Interop.AppendMenuW(
            menu,
            Interop.MfString | (isStartingWithWindows ? Interop.MfChecked : 0),
            Item.Startup,
            "Start with Windows"
        );
        Interop.AppendMenuW(menu, Interop.MfSeparator, 0, null);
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

    void Act(nuint item)
    {
        switch (item)
        {
            case Item.Reconnect:
                Reconnect();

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

    void Quit()
    {
        presence.Release();
        RemoveIcon();
        Interop.DestroyWindow(window);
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
    void Reconnect()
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

    void ToggleStartup()
    {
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

    void OpenLogs()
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
    void OpenInShell(string target, string? through = null)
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

    void AddIcon()
    {
        var data = IconData(Interop.NifIcon | Interop.NifMessage | Interop.NifTip);
        data.hIcon = icon;
        data.szTip = $"{Identity.AppName} {Identity.Version}";
        data.uCallbackMessage = TrayCallback;
        Interop.Shell_NotifyIconW(Interop.NimAdd, ref data);
    }

    void RemoveIcon()
    {
        var data = IconData(0);
        Interop.Shell_NotifyIconW(Interop.NimDelete, ref data);
    }

    void Notify(string title, string body)
    {
        var data = IconData(Interop.NifInfo);
        data.szInfoTitle = title;
        data.szInfo = body;
        Interop.Shell_NotifyIconW(Interop.NimModify, ref data);
    }

    Interop.NotifyIconData IconData(uint flags) => new()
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
