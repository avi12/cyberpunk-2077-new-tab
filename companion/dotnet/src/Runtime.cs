using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

namespace CyberpunkJourneys;

/// <summary>
/// Where the resident app actually runs from, which is never inside the package.
///
/// Windows cannot replace a file a process has open, so an app that sits in the tray all day from
/// its own install directory is an app whose updates wait for it to be closed. The way around it is
/// the one Squirrel uses: keep the install location for handing over, and run the copy.
///
/// So a package entry point is a launcher. It copies itself into the reader's own directory under
/// its version number, hands the running app over to that copy, and exits - about thirty
/// milliseconds, after which nothing in `WindowsApps` is held open by anything and the Store may
/// swap the package whenever it likes.
///
/// The copy is versioned for the same reason the package is: the build that is running holds its own
/// file too, so the next one arrives beside it rather than on top of it.
/// </summary>
internal static class Runtime
{
    /// <summary>Old versions are only in the way, and only once nothing is running from them.</summary>
    const string AppFolder = "app";

    /// <summary>Long enough for a tray to take a stop and let go, short enough to never feel stuck.</summary>
    const int HandoverWaitMilliseconds = 5000;
    const int HandoverPollMilliseconds = 100;

    public static string VersionsDirectory => Path.Combine(Identity.AppDataDirectory, AppFolder);

    /// <summary>
    /// Whether this process is the one Windows started out of the package, which is the only one that
    /// hands anything over. It is deliberately not the same question as `Install.IsPackaged`: the copy
    /// belongs to the package too, and a copy that read itself as a launcher would hand over to
    /// itself, and that copy to the next, without end.
    /// </summary>
    public static bool IsInsidePackage =>
        (Environment.ProcessPath ?? "").IndexOf(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) >= 0;

    static string CopyDirectory => Path.Combine(VersionsDirectory, Identity.Version);

    static string CopyPath => Path.Combine(CopyDirectory, Path.GetFileName(Environment.ProcessPath ?? ""));

    /// <summary>
    /// Hands the tray over to a copy of this build outside the package and returns immediately.
    ///
    /// A copy of this same version already running is the app already being what this package has,
    /// so nothing happens - launching an app twice should not restart it. Any other version running
    /// is the one this replaces, and it is asked to quit rather than killed: it has an icon to take
    /// down on its way out.
    /// </summary>
    public static int HandOver()
    {
        var running = Presence.RunningVersion();
        if (running == Identity.Version)
        {
            return 0;
        }

        var copyPath = EnsureCopy();
        if (running.Length > 0 && !StopRunning())
        {
            throw new InvalidOperationException($"{Identity.AppName} {running} is running and would not stop");
        }

        Log.Write($"handing the tray over to {copyPath}");
        Process.Start(new ProcessStartInfo
        {
            FileName = copyPath,
            Arguments = Command.Tray,
            UseShellExecute = true
        });

        RemoveOtherVersions();

        return 0;
    }

    /// <summary>
    /// The copy is written once per version and read every time after. A build already there is this
    /// same build - the directory is its version number - so it is not written again.
    /// </summary>
    static string EnsureCopy()
    {
        var copyPath = CopyPath;
        if (File.Exists(copyPath))
        {
            return copyPath;
        }

        Directory.CreateDirectory(CopyDirectory);
        File.Copy(Environment.ProcessPath ?? "", copyPath, true);

        return copyPath;
    }

    static bool StopRunning()
    {
        if (!Presence.RequestStop())
        {
            return false;
        }

        var deadline = DateTime.UtcNow.AddMilliseconds(HandoverWaitMilliseconds);
        while (DateTime.UtcNow < deadline)
        {
            if (!Presence.IsRunning())
            {
                return true;
            }

            Thread.Sleep(HandoverPollMilliseconds);
        }

        return false;
    }

    /// <summary>
    /// The version the package holds right now, asked the way Edge asks: the registered host is
    /// started and told to say what it is. One short-lived process, which is what a browser
    /// extension's own update check costs too.
    ///
    /// Empty when there is nothing to ask - unpackaged, or an install that has never been made - and
    /// empty is not news, so nothing happens on it.
    /// </summary>
    public static string InstalledVersion()
    {
        var (version, _) = RegisteredHost.AskVersion(Install.Read().RegisteredManifestPath);

        return version;
    }

    /// <summary>
    /// Hands the running app back to the package, which hands it on to a copy of its own build. The
    /// alias is what the package publishes for exactly this, and it forwards the word given to it -
    /// so what starts is a launcher, and the launcher stops whatever is running before it starts.
    ///
    /// Nothing is awaited: the app being stopped is this one.
    /// </summary>
    public static void TakeOverFromPackage()
    {
        var alias = Path.Combine(Identity.LocalAppData, "Microsoft", "WindowsApps", Identity.HostAlias);
        if (!File.Exists(alias))
        {
            return;
        }

        Log.Write($"a newer build is installed - handing back to {alias}");
        Process.Start(new ProcessStartInfo
        {
            FileName = alias,
            Arguments = Command.Tray,
            UseShellExecute = true
        });
    }

    /// <summary>
    /// Every version but this one, and only where it will go quietly: a directory still in use
    /// refuses to be deleted, which is the right answer rather than something to work around - the
    /// next handover will find it gone.
    /// </summary>
    static void RemoveOtherVersions()
    {
        if (!Directory.Exists(VersionsDirectory))
        {
            return;
        }

        foreach (var directory in Directory.EnumerateDirectories(VersionsDirectory))
        {
            if (Path.GetFileName(directory) == Identity.Version)
            {
                continue;
            }

            try
            {
                Directory.Delete(directory, true);
            }
            catch (Exception)
            {
                // Still running, or still being written to. Either way it is not this run's business.
            }
        }
    }
}
