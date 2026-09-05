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
        var candidate = EdgePaths.ResolveProfile(profile, EdgePaths.JourneysDatabasePath);
        if (candidate is null)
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
    /// Edge holds the database open with a live write-ahead log, so the file set is copied to a temp
    /// directory and the copy is what gets opened - a snapshot read that never contends with the
    /// writer.
    /// </summary>
    static Snapshot? ReadNewestSnapshot(string databasePath)
    {
        var temporaryDirectory = CreateTemporaryDirectory();
        try
        {
            return ReadCopy(CopyDatabase(databasePath, temporaryDirectory));
        }
        finally
        {
            DeleteDirectory(temporaryDirectory);
        }
    }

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

    static Snapshot? ReadCopy(string copyPath)
    {
        using var database = new SqliteDatabase(copyPath);
        using var statement = database.Prepare(NewestSnapshotQuery);
        if (!statement.Step())
        {
            return null;
        }

        var snapshotMilliseconds =
            statement.ReadInteger(0) / MicrosecondsPerMillisecond - FiletimeUnixOffsetMilliseconds;
        var stored = Json.ReadRootObject(statement.ReadText(1));

        return new Snapshot(Json.RawArrayMember(stored, "journeys"), IsoTime(snapshotMilliseconds));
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

    sealed class Snapshot(string journeys, string snapshotTime)
    {
        /// <summary>The array as Edge wrote it, never re-serialized.</summary>
        public string Journeys { get; } = journeys;

        public string SnapshotTime { get; } = snapshotTime;
    }
}
