using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;

namespace CyberpunkJourneys;

/// <summary>The words this app answers to, spelled once so nothing has to spell them again.</summary>
internal static class Command
{
    public const string Host = "host";
    public const string Install = "install";
    public const string Uninstall = "uninstall";
    public const string Status = "status";
    public const string Start = "start";
    public const string Stop = "stop";
    public const string Run = "run";
    public const string Tray = "tray";
    public const string Read = "read";
    public const string ReadTips = "read-tips";
    public const string Profiles = "profiles";
}

/// <summary>
/// The app's front door.
///
///   cyberpunk-journeys install     connect it to Edge
///   cyberpunk-journeys uninstall   disconnect it again
///   cyberpunk-journeys status      whether Edge can currently reach it, and which build it spawns
///   cyberpunk-journeys start       start the app, so Edge is answered again
///   cyberpunk-journeys stop        ask it to quit, which switches the feature off
///   cyberpunk-journeys tray        be the app: hold presence and put an icon in the tray
///   cyberpunk-journeys run         the same without the icon, for watching it work
///   cyberpunk-journeys host        answer one native messaging request on stdin, the way Edge asks
///   cyberpunk-journeys read        print the journeys it would hand over, as JSON
///   cyberpunk-journeys read-tips   print the Copilot tips it would hand over, as JSON
///   cyberpunk-journeys profiles    open the window for choosing which Edge profile is read
///
/// Being connected to Edge and being running are two different things: `install` puts the app where
/// Edge can find it, and only a running app answers what Edge asks. `start` and `stop` are that
/// second switch, and `status` says which way both are set.
///
/// `install` accepts `--extension-id &lt;id&gt;` (repeatable) to additionally allow a development build of
/// the extension, which is loaded from a different key and so has a different id.
/// </summary>
internal static class Program
{
    /// <summary>
    /// Chromium spawns a host with the calling extension's origin as its first argument. Reading it
    /// as "be a host" is what lets Edge be pointed straight at this executable, with no launcher
    /// script in between to add the word.
    /// </summary>
    const string ExtensionOriginPrefix = "chrome-extension://";

    const string ExtensionIdFlag = "--extension-id";

    static readonly Dictionary<string, Func<string[], int>> Commands = new(StringComparer.Ordinal)
    {
        [Command.Host] = _ => CyberpunkJourneys.Host.Run(),
        [Command.Install] = RunInstall,
        [Command.Uninstall] = _ => RunUninstall(),
        [Command.Status] = _ => RunStatus(),
        [Command.Start] = _ => RunStart(),
        [Command.Stop] = _ => RunStop(),
        // Started out of the package, this is the launcher: it hands the tray over to a copy
        // outside, so nothing an update needs to replace is ever held open. See `Runtime`.
        [Command.Tray] = _ => Runtime.IsInsidePackage ? Runtime.HandOver() : Tray.Run(),
        [Command.Run] = _ => RunInConsole(),
        [Command.Read] = _ => Print(Journeys.Read("")),
        [Command.ReadTips] = _ => Print(Tips.Read("")),
        [Command.Profiles] = _ => RunProfiles()
    };

    [STAThread]
    static int Main(string[] arguments)
    {
        var command = CommandFrom(arguments);

        if (!Commands.TryGetValue(command, out var run))
        {
            Report.Failure(
                Identity.AppName,
                $"unknown command \"{command}\" - expected one of: {string.Join(", ", Commands.Keys)}"
            );

            return 1;
        }

        return RunOrReport(command, () => run(arguments));
    }

    /// <summary>
    /// The picker, and the only command that starts WinUI at all - the host Edge spawns and the
    /// resident tray both run to completion without it, which is what keeps a UI framework out of
    /// everything that runs all day. See the csproj.
    ///
    /// Starting it is the whole of this: initialise CsWinRT, then hand this thread to the app with a
    /// dispatcher synchronization context so what the window awaits resumes on it. Lifted from the
    /// generated entry point the csproj suppresses, which is the only reason it is spelled out here
    /// rather than being a line. It returns when the window closes.
    /// </summary>
    static int RunProfiles()
    {
        // One window, however many clicks asked for it. A tray icon takes a double click as two
        // single ones and the second arrives while the first window is still starting, so the guard
        // has to be here, before anything is drawn, rather than in the window that does not exist yet.
        using var onlyPicker = new Mutex(true, PickerMutexName, out var isOnlyPicker);
        if (!isOnlyPicker)
        {
            FocusOpenPicker();

            return 0;
        }

        WinRT.ComWrappersSupport.InitializeComWrappers();
        Microsoft.UI.Xaml.Application.Start(started =>
        {
            var queue = Microsoft.UI.Dispatching.DispatcherQueue.GetForCurrentThread();
            SynchronizationContext.SetSynchronizationContext(
                new Microsoft.UI.Dispatching.DispatcherQueueSynchronizationContext(queue)
            );
            _ = new App();
        });

        return 0;
    }

    /// <summary>
    /// The picker already up, brought forward - and restored first, since a window somebody minimised
    /// is still a window and raising it without unminimising it does nothing anyone can see.
    ///
    /// Found by looking for the one process of this app that has a window. The tray has none - it is
    /// a message-only window nobody can see - and the host Edge spawns has none either, so whatever
    /// has one is the picker.
    /// </summary>
    static void FocusOpenPicker()
    {
        var self = Environment.ProcessId;
        foreach (var process in Process.GetProcessesByName(Identity.AppName))
        {
            using (process)
            {
                if (process.Id == self || process.MainWindowHandle == 0)
                {
                    continue;
                }

                Interop.ShowWindow(process.MainWindowHandle, Interop.ShowRestore);
                Interop.SetForegroundWindow(process.MainWindowHandle);

                return;
            }
        }
    }

    /// <summary>
    /// Local to the session, so two people signed into the same machine each get their own picker -
    /// they have their own Edge profiles and their own choice to make.
    /// </summary>
    static readonly string PickerMutexName = $@"Local\{Identity.HostName}.picker";

    /// <summary>
    /// Two ways to be told what to do. Edge names the calling extension's origin, which means "be a
    /// host"; everything else says the word outright.
    ///
    /// Nothing said at all is the tray. That is what a windowed app double-clicked from Explorer
    /// should do, what the package's tray alias means, and - the reason it is not `status` - the one
    /// default that cannot start something. `status` asks the registered host its version by running
    /// it, so a bare launch that meant `status` would run the registered host, which is this same
    /// executable, which would mean `status` again. That loop was measured at 1,871 processes.
    /// </summary>
    static string CommandFrom(string[] arguments)
    {
        if (arguments.Length == 0)
        {
            return Command.Tray;
        }

        return arguments[0].StartsWith(ExtensionOriginPrefix, StringComparison.Ordinal)
            ? Command.Host
            : arguments[0];
    }

    static int RunOrReport(string command, Func<int> run)
    {
        try
        {
            var code = run();
            Report.Finish(Identity.AppName);

            return code;
        }
        catch (Exception error)
        {
            Log.Write($"{command} failed - {error.Message}");
            Report.Failure(Identity.AppName, error.Message);

            return 1;
        }
    }

    static int RunInstall(string[] arguments)
    {
        var installed = Install.Perform(ExtraExtensionIds(arguments));
        Report.Line($"{Identity.AppName} {Identity.Version} is connected to Edge");
        Report.Line($"  manifest  : {installed.ManifestPath}");
        Report.Line($"  host      : {installed.HostEntry}");
        Report.Line($"  packaged  : {(installed.IsPackaged ? "yes" : "no")}");
        Report.Line($"  extension : {installed.ExtensionId}");
        Report.Line("an open new tab picks it up within a few seconds - no restart");

        return 0;
    }

    static IEnumerable<string> ExtraExtensionIds(string[] arguments)
    {
        for (var i = 0; i < arguments.Length - 1; i++)
        {
            if (arguments[i] == ExtensionIdFlag)
            {
                yield return arguments[i + 1];
            }
        }
    }

    static int RunUninstall()
    {
        Install.Remove();
        Report.Line($"{Identity.AppName} is disconnected from Edge");

        return 0;
    }

    /// <summary>
    /// Both versions, side by side. This copy is not necessarily the app Edge would spawn - installed
    /// from the Store, the registered executable belongs to whatever build is installed - so the
    /// running host is asked rather than assumed, and a mismatch is there to be seen.
    /// </summary>
    static int RunStatus()
    {
        var state = Install.Read();
        var isAppRunning = Presence.IsRunning();
        var (version, error) = RegisteredHost.AskVersion(state.RegisteredManifestPath);

        Report.Line($"{Identity.AppName} {Identity.Version}");
        Report.Line($"  connected   : {(state.IsInstalled ? "yes" : "no")}");
        Report.Line($"  app         : {(isAppRunning ? "running" : "not running")}");
        Report.Line($"  manifest    : {state.ManifestPath}");
        Report.Line($"  registered  : {(state.RegisteredManifestPath.Length > 0 ? state.RegisteredManifestPath : "nothing")}");
        Report.Line($"  host        : {state.HostEntry}");
        Report.Line($"  packaged    : {(state.IsPackaged ? "yes" : "no")}");
        Report.Line($"  extension id: {state.ExtensionId}");
        Report.Line($"  this build  : {Identity.Version}");
        Report.Line($"  licence     : {(Licence.IsChecked ? "checked against the Store" : "not checked - free build")}");
        Report.Line($"  running host: {(version.Length > 0 ? version : $"not reached - {error}")}");

        if (!state.IsInstalled)
        {
            Report.Line($"run \"{Identity.AppName} {Command.Install}\" to connect it");

            return 0;
        }

        if (!isAppRunning)
        {
            Report.Line($"run \"{Identity.AppName} {Command.Start}\" to start it - Edge is told no until then");
        }

        if (version.Length > 0 && version != Identity.Version)
        {
            Report.Line($"heads up: Edge would spawn {version}, not the {Identity.Version} in this folder");
        }

        return 0;
    }

    /// <summary>
    /// Handed to the shell rather than started as a child, so the app outlives the console that asked
    /// for it - the point of it is to still be there tomorrow. Started as a child it would inherit
    /// this console's pipes and hold them open for as long as it ran, which reads to whoever is
    /// waiting on the command as a `start` that never finishes.
    /// </summary>
    static int RunStart()
    {
        if (Presence.IsRunning())
        {
            Report.Line($"{Identity.AppName} is already running");

            return 0;
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = Environment.ProcessPath ?? "",
            Arguments = Command.Tray,
            UseShellExecute = true
        });

        if (!Presence.WaitUntilRunning(true))
        {
            throw new InvalidOperationException($"{Identity.AppName} was started but never answered");
        }

        Report.Line($"{Identity.AppName} is running - Edge is answered again");

        return 0;
    }

    static int RunStop()
    {
        if (!Presence.IsRunning())
        {
            Report.Line($"{Identity.AppName} is not running");

            return 0;
        }

        if (!Presence.RequestStop())
        {
            throw new InvalidOperationException($"{Identity.AppName} is running but does not take a stop");
        }

        if (!Presence.WaitUntilRunning(false))
        {
            throw new InvalidOperationException($"{Identity.AppName} took the stop but is still running");
        }

        Report.Line($"{Identity.AppName} has stopped - Edge is told no until it is started again");

        return 0;
    }

    /// <summary>The app minus the tray icon: what a person runs to keep it alive without one.</summary>
    static int RunInConsole()
    {
        var stopped = new ManualResetEventSlim(false);
        if (!Presence.Hold(stopped.Set))
        {
            Report.Line($"{Identity.AppName} is already running");

            return 0;
        }

        Report.Line($"{Identity.AppName} {Identity.Version} is running - \"{Identity.AppName} {Command.Stop}\" ends it");
        stopped.Wait();
        Presence.Release();
        Report.Line($"{Identity.AppName} has stopped");

        return 0;
    }

    /// <summary>
    /// UTF-8, and a bare newline: what Edge stored is full of text no code page holds, and this is
    /// output someone is going to pipe into a file or a diff.
    /// </summary>
    static int Print(Payload payload)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Report.Line(payload.ToIndentedJson());

        return 0;
    }
}
