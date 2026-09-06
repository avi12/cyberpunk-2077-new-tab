using System;
using System.Globalization;
using System.IO;

namespace CyberpunkJourneys;

/// <summary>
/// Reading Edge's journeys database. The one piece of real work this app does; everything else is
/// plumbing that carries the answer to the extension.
/// </summary>
internal static class Journeys
{
    /// <summary>Edge stores the snapshot time as a Windows filetime; this is its offset from the Unix epoch.</summary>
    const long FiletimeUnixOffsetMilliseconds = 11_644_473_600_000;

    const long MicrosecondsPerMillisecond = 1000;

    const string NewestSnapshotQuery =
        "SELECT time_stamp, journeys_data FROM journeys_data ORDER BY time_stamp DESC LIMIT 1";

    const string SnapshotFileName = "EdgeJourneys.db";

    /// <summary>The write-ahead log and shared-memory sidecars; only the database itself is required.</summary>
    static readonly string[] DatabaseFileSuffixes = ["", "-wal", "-shm"];

    /// <summary>Always answers - a refusal is a result, not an exception.</summary>
    public static Payload Read(string profile)
    {
        if (EdgePaths.ResolveProfile(profile, EdgePaths.JourneysDatabasePath) is not { } candidate)
        {
            return Payload.Refusal("No Edge profile on this machine has generated any journeys yet");
        }

        var snapshot = ReadNewestSnapshot(candidate.FilePath);

        return Payload.Success()
            .AddText("profile", candidate.Profile)
            .AddRaw("journeys", snapshot?.Journeys ?? "[]")
            .AddText("snapshotTime", snapshot?.SnapshotTime);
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
    static Snapshot? ReadNewestSnapshot(string databasePath)
    {
        if (TryRead(databasePath, SqliteInterop.OpenReadOnly, out var live))
        {
            return live;
        }

        // Worth a line: it is the difference between answering in a few milliseconds and copying
        // tens of megabytes first, and the only way to know which happened on a given machine.
        Log.Write("journeys: the live database would not open, reading a copy");

        var temporaryDirectory = CreateTemporaryDirectory();
        try
        {
            TryRead(CopyDatabase(databasePath, temporaryDirectory), OpenCopy, out var copied);

            return copied;
        }
        finally
        {
            DeleteDirectory(temporaryDirectory);
        }
    }

    /// <summary>
    /// Whether the database could be read at all, which is a different question from whether it held
    /// anything - a database that opens and answers "no rows" is read, and is not worth copying to
    /// ask again.
    /// </summary>
    static bool TryRead(string databasePath, int flags, out Snapshot? snapshot)
    {
        snapshot = null;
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
        catch (Exception)
        {
            return false;
        }
    }

    const int OpenCopy = SqliteInterop.OpenReadWrite | SqliteInterop.OpenCreate;

    static string CopyDatabase(string databasePath, string temporaryDirectory)
    {
        var copyPath = Path.Combine(temporaryDirectory, SnapshotFileName);
        foreach (var suffix in DatabaseFileSuffixes)
        {
            if (File.Exists(databasePath + suffix))
            {
                File.Copy(databasePath + suffix, copyPath + suffix, true);
            }
        }

        return copyPath;
    }

    static string CreateTemporaryDirectory()
    {
        var path = Path.Combine(Path.GetTempPath(), $"cyberpunk-journeys-{Path.GetRandomFileName()}");
        Directory.CreateDirectory(path);

        return path;
    }

    /// <summary>A temp directory that outlives its read costs a few kilobytes; a throw here costs the answer.</summary>
    static void DeleteDirectory(string path)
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

    /// <summary>The same shape `Date.prototype.toISOString` gives, which is what the extension parses.</summary>
    static string IsoTime(long milliseconds) => DateTimeOffset
        .FromUnixTimeMilliseconds(milliseconds)
        .UtcDateTime
        .ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    /// <summary>`Journeys` is the array as Edge wrote it, never re-serialized.</summary>
    readonly record struct Snapshot(string Journeys, string SnapshotTime);
}
