using System;
using System.IO;
using System.Threading;

namespace CyberJourneys;

/// <summary>
/// Telling the app when the set of profiles it can offer has moved under it.
///
/// Three things change that set, and each gets its own narrow watch rather than one wide one over a
/// directory a browser writes to constantly: a profile directory appearing or going, the journeys
/// database appearing or going inside one - which is Copilot Journeys being turned on or off - and
/// `Local State` being rewritten, which is how a profile gets renamed.
///
/// Every one of them arrives as the same word: something changed, look again. Nothing here says what
/// changed, because nothing that reads it wants to know - the list is cheap to rebuild and a rebuilt
/// list cannot disagree with itself the way a patched one can.
/// </summary>
internal sealed class ProfileWatch : IDisposable
{
    /// <summary>Edge rewrites a file by replacing it, which is two or three events for one change.</summary>
    private static readonly TimeSpan SettleFor = TimeSpan.FromMilliseconds(400);

    private readonly FileSystemWatcher[] watchers;

    private readonly Timer settle;

    private ProfileWatch(FileSystemWatcher[] watchers, Timer settle)
    {
        this.watchers = watchers;
        this.settle = settle;
    }

    /// <summary>
    /// Starts watching, or does not and says so by answering nothing. Edge not being installed is the
    /// ordinary way that happens, and it is not a fault: there is nothing to watch and nothing the
    /// caller should do differently, since the list it would rebuild is empty either way.
    /// </summary>
    public static ProfileWatch? Start(Action onChanged)
    {
        if (!Directory.Exists(EdgePaths.UserDataDirectory))
        {
            return null;
        }

        try
        {
            var settleTimer = new Timer(_ => onChanged(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
            var createdWatchers = new[]
            {
                // Journeys turned on or off, anywhere under the root: the filename is the filter, so
                // the rest of what a browser writes never reaches this process.
                Watch(EdgePaths.JourneysDatabaseFileName, NotifyFilters.FileName, true),
                // A profile created or deleted.
                Watch("*", NotifyFilters.DirectoryName, false),
                // A profile renamed.
                Watch(EdgePaths.LocalStateFileName, NotifyFilters.LastWrite, false)
            };

            foreach (var watcher in createdWatchers)
            {
                Subscribe(watcher, settleTimer);
            }

            return new ProfileWatch(createdWatchers, settleTimer);
        }
        catch (Exception error)
        {
            Log.Write($"profiles: could not be watched - {error.Message}");

            return null;
        }
    }

    /// <summary>
    /// Every kind of change is the same word to whoever asked - something moved, look again - so all
    /// four events go to one place, and the watch's own failure goes to the log instead.
    /// </summary>
    private static void Subscribe(FileSystemWatcher watcher, Timer settle)
    {
        watcher.Created += (_, _) => Restart(settle);
        watcher.Deleted += (_, _) => Restart(settle);
        watcher.Renamed += (_, _) => Restart(settle);
        watcher.Changed += (_, _) => Restart(settle);
        // A watch that dies takes the live updating with it and nothing else - the menu and the
        // window still rebuild their list every time they are opened.
        watcher.Error += (_, e) => Log.Write($"profiles: watch stopped - {e.GetException().Message}");
        watcher.EnableRaisingEvents = true;
    }

    private static FileSystemWatcher Watch(string filter, NotifyFilters notify, bool isRecursive) => new(EdgePaths.UserDataDirectory, filter)
    {
        NotifyFilter = notify,
        IncludeSubdirectories = isRecursive
    };

    /// <summary>The burst restarts the clock, so the caller is told once, after it has stopped.</summary>
    private static void Restart(Timer settle) => settle.Change(SettleFor, Timeout.InfiniteTimeSpan);

    public void Dispose()
    {
        foreach (var watcher in watchers)
        {
            watcher.EnableRaisingEvents = false;
            watcher.Dispose();
        }

        settle.Dispose();
    }
}
