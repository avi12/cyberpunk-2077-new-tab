using System;
using System.IO;

namespace CyberJourneys;

/// <summary>
/// Where the resident app actually runs from, which is never inside the package.
///
/// Windows cannot replace a file a process has open, so an app that sits in the tray all day from
/// its own install directory is an app whose updates wait for it to be closed. The way around it is
/// the one Squirrel uses: keep the install location for handing over, and run the copy.
///
/// So a package entry point is a launcher. It copies the build into the reader's own directory under
/// its version number, hands the running app over to that copy, and exits - after which nothing in
/// `WindowsApps` is held open by anything and the Store may swap the package whenever it likes.
///
/// The copy is the whole build and not just the executable. It was one file when this app was
/// compiled ahead of time to a native binary; a WinUI app is an executable and the framework beside
/// it, and an executable copied away from that framework does not start at all.
///
/// The copy is versioned for the same reason the package is: the build that is running holds its own
/// files too, so the next one arrives beside it rather than on top of it.
/// </summary>
internal static class Runtime
{
    /// <summary>Old versions are only in the way, and only once nothing is running from them.</summary>
    private const string AppFolder = "app";

    /// <summary>
    /// The directory Windows installs packages into, as it appears inside a path. Two files ask "did
    /// this come out of a package" and they used to spell it separately - the same string, in two
    /// answers that have to agree, which is how they come not to.
    /// </summary>
    public const string PackagedAppsSegment = @"\WindowsApps";

    public static string VersionsDirectory => Path.Combine(Identity.AppDataDirectory, AppFolder);

    /// <summary>
    /// Whether this process is the one Windows started out of the package, which is the only one that
    /// hands anything over. It is deliberately not the same question as `Install.IsPackaged`: the copy
    /// belongs to the package too, and a copy that read itself as a launcher would hand over to
    /// itself, and that copy to the next, without end.
    /// </summary>
    public static bool IsInsidePackage =>
        Identity.ExecutablePath.Contains(PackagedAppsSegment, StringComparison.OrdinalIgnoreCase);

    private static string CopyDirectory => Path.Combine(VersionsDirectory, Identity.Version);

    private static string CopyPath => Path.Combine(CopyDirectory, Path.GetFileName(Identity.ExecutablePath));

    /// <summary>
    /// Written last, once every file is across. The executable arriving is not the copy being
    /// finished - it is one of hundreds, and a run interrupted halfway leaves a directory that looks
    /// complete and starts into a missing dependency. This file existing is the only thing that means
    /// "all of it is here".
    /// </summary>
    private static string CopyCompletedPath => Path.Combine(CopyDirectory, ".complete");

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
        var isStopped = running.Length == 0 || (Presence.RequestStop() && Presence.WaitUntilRunning(false));
        if (!isStopped)
        {
            throw new InvalidOperationException($"{Identity.AppName} {running} is running and would not stop");
        }

        Log.Write($"handing the tray over to {copyPath}");
        Shell.Start(copyPath, Command.Tray);

        RemoveOtherVersions();

        return 0;
    }

    /// <summary>
    /// The copy is written once per version and read every time after. A build already there is this
    /// same build - the directory is its version number - so it is not written again, which is what
    /// keeps the cost of a launch at nothing and pays it only when the Store has handed over a new
    /// one.
    /// </summary>
    private static string EnsureCopy()
    {
        if (File.Exists(CopyCompletedPath))
        {
            return CopyPath;
        }

        // A directory left over from a copy that did not finish is not worth reasoning about file by
        // file: it goes, and this run writes all of it.
        if (Directory.Exists(CopyDirectory))
        {
            Directory.Delete(CopyDirectory, true);
        }

        CopyTree(Path.GetDirectoryName(Identity.ExecutablePath) ?? "", CopyDirectory);
        File.WriteAllText(CopyCompletedPath, Identity.Version);

        return CopyPath;
    }

    /// <summary>
    /// One directory onto another, whole. Written out rather than shelled to a copier because this
    /// runs in the launcher, ahead of the tray, and a second process there is a second thing that can
    /// fail on a machine nobody is watching.
    /// </summary>
    private static void CopyTree(string source, string destination)
    {
        Directory.CreateDirectory(destination);

        foreach (var file in Directory.EnumerateFiles(source))
        {
            File.Copy(file, Path.Combine(destination, Path.GetFileName(file)), true);
        }

        foreach (var directory in Directory.EnumerateDirectories(source))
        {
            CopyTree(directory, Path.Combine(destination, Path.GetFileName(directory)));
        }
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
        if (!File.Exists(Identity.HostAliasPath))
        {
            return;
        }

        Log.Write($"a newer build is installed - handing back to {Identity.HostAliasPath}");
        Shell.Start(Identity.HostAliasPath, Command.Tray);
    }

    /// <summary>
    /// Every version but this one, and only where it will go quietly: a directory still in use
    /// refuses to be deleted, which is the right answer rather than something to work around - the
    /// next handover will find it gone.
    /// </summary>
    private static void RemoveOtherVersions()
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
