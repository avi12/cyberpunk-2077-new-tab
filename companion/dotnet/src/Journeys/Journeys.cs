using System;
using System.Globalization;
using System.IO;

namespace CyberJourneys;

/// <summary>
/// Reading Edge's journeys database. The one piece of real work this app does; everything else is
/// plumbing that carries the answer to the extension.
/// </summary>
internal static class Journeys
{
    /// <summary>Edge stores the snapshot time as a Windows filetime; this is its offset from the Unix epoch.</summary>
    private const long FiletimeUnixOffsetMilliseconds = 11_644_473_600_000;

    private const long MicrosecondsPerMillisecond = 1000;

    private const string NewestSnapshotQuery =
        "SELECT time_stamp, journeys_data FROM journeys_data ORDER BY time_stamp DESC LIMIT 1";

    /// <summary>A copied database is recovered from its log before it reads, and recovery is a write.</summary>
    private const int OpenCopy = SqliteInterop.OpenReadWrite | SqliteInterop.OpenCreate;

    /// <summary>The write-ahead log and shared-memory sidecars; only the database itself is required.</summary>
    private static readonly string[] DatabaseFileSuffixes = ["", "-wal", "-shm"];

    /// <summary>Always answers - a refusal is a result, not an exception.</summary>
    public static Payload Read(string profile)
    {
        if (EdgePaths.ResolveProfile(profile, EdgePaths.JourneysDatabasePath) is not { } candidate)
        {
            return Payload.NothingToRead("No Edge profile on this machine has generated any journeys yet");
        }

        var (snapshot, error) = ReadNewestSnapshot(candidate.FilePath);
        if (error.Length > 0)
        {
            // A refusal rather than an empty answer. Every way of not being able to read the file -
            // a lock, a permission, an antivirus holding it - used to arrive as "no journeys", which
            // reads to a person as an app that works and a browser with nothing to show.
            Log.Write($"journeys: could not be read - {error}");

            return Payload.Refusal($"Edge's journeys database could not be read - {error}");
        }

        return Payload.Success()
            .AddText("profile", candidate.Profile)
            .AddRaw("journeys", snapshot?.Journeys ?? "[]")
            .AddText("snapshotTime", snapshot?.SnapshotTime);
    }

    /// <summary>
    /// The time on the newest snapshot, and nothing else. This is the watch's question - has Edge
    /// written a journey since I last looked - and it has to be answerable for pennies, because
    /// Edge's own page-content rows land in the same write-ahead log on every page a reader visits
    /// and this is asked on each of them.
    ///
    /// It is the same query the read runs, with only its first column looked at: the snapshot itself
    /// lives in overflow pages SQLite never walks unless the column is asked for, so this costs a
    /// read-only open and one row of an index.
    ///
    /// Zero for every way of not being able to tell - no profile, a lock, a half-written file - which
    /// is the answer a watch acts on by leaving things exactly as they were. Never a copy: a value
    /// that costs tens of megabytes to learn is not a value worth learning on every page visit.
    /// </summary>
    public static long NewestSnapshotTime(string profile)
    {
        if (EdgePaths.ResolveProfile(profile, EdgePaths.JourneysDatabasePath) is not { } candidate)
        {
            return 0;
        }

        try
        {
            using var database = new SqliteDatabase(candidate.FilePath, SqliteInterop.OpenReadOnly);
            using var statement = database.Prepare(NewestSnapshotQuery);

            return statement.Step() ? statement.ReadInteger(0) : 0;
        }
        catch (Exception)
        {
            return 0;
        }
    }

    /// <summary>
    /// The live database first, and a copy of it only when that will not do.
    ///
    /// A write-ahead log exists so that readers and the writer can work at the same time, so opening
    /// Edge's own file read-only is the ordinary thing to do and costs nothing. It does not always
    /// work - a browser that is closed may have left no shared-memory index for a read-only
    /// connection to attach to, and a database held under an exclusive lock refuses outright - and
    /// for those the file set is copied to a temp directory and the copy is opened read-write, since
    /// recovering a copied log is a write.
    ///
    /// The copy is worth avoiding: measured here, it is 52 MB and about two thirds of what answering
    /// Edge costs.
    /// </summary>
    private static (Snapshot? Snapshot, string Error) ReadNewestSnapshot(string databasePath)
    {
        if (TryRead(databasePath, SqliteInterop.OpenReadOnly, out var live, out var liveError))
        {
            return (live, "");
        }

        // Worth a line: it is the difference between answering in a few milliseconds and copying
        // tens of megabytes first, and the only way to know which happened on a given machine. The
        // reason comes with it, because "would not open" is also what a blocked read looks like.
        Log.Write($"journeys: the live database would not open, reading a copy - {liveError}");

        return ReadCopy(databasePath);
    }

    /// <summary>
    /// The directory, the copy and the read of it. All three are worth catching together: on a
    /// machine where something is watching, the refusal lands on whichever of them it reaches first,
    /// and either way the answer a caller needs is the same sentence.
    /// </summary>
    private static (Snapshot? Snapshot, string Error) ReadCopy(string databasePath)
    {
        try
        {
            using var scratch = new ScratchCopy();
            var copyPath = CopyDatabase(databasePath, scratch.DirectoryPath);
            if (TryRead(copyPath, OpenCopy, out var copied, out var copyError))
            {
                return (copied, "");
            }

            return (null, copyError);
        }
        catch (Exception error)
        {
            return (null, error.Message);
        }
    }

    /// <summary>
    /// Whether the database could be read at all, which is a different question from whether it held
    /// anything - a database that opens and answers "no rows" is read, and is not worth copying to
    /// ask again.
    /// </summary>
    private static bool TryRead(string databasePath, int flags, out Snapshot? snapshot, out string error)
    {
        snapshot = null;
        error = "";
        try
        {
            using var database = new SqliteDatabase(databasePath, flags);
            using var statement = database.Prepare(NewestSnapshotQuery);
            if (!statement.Step())
            {
                return true;
            }

            var snapshotMilliseconds =
                statement.ReadInteger(0) / MicrosecondsPerMillisecond - FiletimeUnixOffsetMilliseconds;
            var stored = Json.ReadRootObject(statement.ReadText(1));
            snapshot = new Snapshot(Json.RawArrayMember(stored, "journeys"), IsoTime(snapshotMilliseconds));

            return true;
        }
        catch (Exception failure)
        {
            error = failure.Message;

            return false;
        }
    }

    /// <summary>
    /// The copy keeps the original's file name, which is not a nicety: SQLite finds a database's
    /// write-ahead log by deriving its name from the database's own, so a copy called anything else
    /// is a copy that cannot replay the log beside it - and what is read back is then whatever was
    /// last checkpointed rather than what Edge has written.
    /// </summary>
    private static string CopyDatabase(string databasePath, string temporaryDirectory)
    {
        var copyPath = Path.Combine(temporaryDirectory, Path.GetFileName(databasePath));
        foreach (var suffix in DatabaseFileSuffixes)
        {
            if (File.Exists(databasePath + suffix))
            {
                File.Copy(databasePath + suffix, copyPath + suffix, true);
            }
        }

        return copyPath;
    }

    /// <summary>The same shape `Date.prototype.toISOString` gives, which is what the extension parses.</summary>
    private static string IsoTime(long milliseconds) => DateTimeOffset
        .FromUnixTimeMilliseconds(milliseconds)
        .UtcDateTime
        .ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    /// <summary>`Journeys` is the array as Edge wrote it, never re-serialized.</summary>
    private readonly record struct Snapshot(string Journeys, string SnapshotTime);
}

/// <summary>
/// A leaf of its own under the one scratch folder, so two hosts Edge spawned at once never read each
/// other's copy - and whatever a killed read left behind goes on the way in, since the disposal that
/// normally removes it is the one thing a kill skips.
///
/// That sweep is why the lease exists. Two hosts at once means one of them can be sweeping while the
/// other is still copying into a directory it made a moment ago, and a read seconds from an answer
/// then fails on a path that was there when it started. A lease held open with nothing shared turns
/// "is this one abandoned" into a question the file system answers.
/// </summary>
internal sealed class ScratchCopy : IDisposable
{
    /// <summary>
    /// Where a copy is made, under this app's own directory rather than in `%TEMP%`.
    ///
    /// One folder then covers everything this app writes - the host manifest, the log, the copy it
    /// runs from, and this - which is what makes "allow this one path" a complete answer for somebody
    /// whose security software has taken an interest. Copying a browser's database somewhere is the
    /// most stealer-shaped thing this app does, and a new random directory under `%TEMP%` every time
    /// is the least allowable shape it could have had.
    /// </summary>
    private const string ScratchFolder = "snapshot";

    private const string LeaseFileName = "reading";

    private readonly FileStream lease;

    public string DirectoryPath { get; }

    public ScratchCopy()
    {
        var root = Path.Combine(Identity.AppDataDirectory, ScratchFolder);
        RemoveAbandonedCopies(root);
        DirectoryPath = Path.Combine(root, Path.GetRandomFileName());
        Directory.CreateDirectory(DirectoryPath);
        lease = new FileStream(
            Path.Combine(DirectoryPath, LeaseFileName),
            FileMode.CreateNew,
            FileAccess.Write,
            FileShare.None
        );
    }

    public void Dispose()
    {
        lease.Dispose();
        Delete(DirectoryPath);
    }

    private static void RemoveAbandonedCopies(string root)
    {
        if (!Directory.Exists(root))
        {
            return;
        }

        foreach (var directory in Directory.EnumerateDirectories(root))
        {
            if (!IsAbandoned(directory))
            {
                continue;
            }

            Delete(directory);
        }
    }

    /// <summary>
    /// A lease that opens is a lease nobody holds, and a directory with no lease in it is one being
    /// made right now - the only two answers, and the second is the one worth leaving alone.
    /// </summary>
    private static bool IsAbandoned(string directory)
    {
        var leasePath = Path.Combine(directory, LeaseFileName);
        if (!File.Exists(leasePath))
        {
            return false;
        }

        try
        {
            File.Open(leasePath, FileMode.Open, FileAccess.ReadWrite, FileShare.None).Dispose();

            return true;
        }
        catch (IOException)
        {
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            return false;
        }
    }

    /// <summary>A directory that outlives its read costs a few kilobytes; a throw here costs the answer.</summary>
    private static void Delete(string path)
    {
        try
        {
            Directory.Delete(path, true);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
