using System;
using System.Globalization;
using System.IO;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// One line per thing worth knowing later, written to the one directory a packaged copy of this app
/// is allowed to write to - the package manifest exempts the app data folder from write
/// virtualization, so a log left anywhere else would land in a private copy nobody can open.
///
/// Nothing here may throw. A missing directory, a file someone has open, a full disk: each of them
/// costs a line and nothing more, because a log that breaks the app is worse than no log at all.
/// </summary>
internal static class Log
{
    public static readonly string FilePath = Path.Combine(Identity.AppDataDirectory, "companion.log");

    /// <summary>
    /// The cap, and the scheme it enforces: when the log outgrows it, it becomes the one previous log
    /// and a new one starts. Two files, never three, so recent history survives and the pair stays
    /// bounded.
    /// </summary>
    private const long MaximumLogBytes = 256 * 1024;

    private static readonly string PreviousFilePath = FilePath + ".1";

    /// <summary>
    /// Written synchronously on purpose: the host answers and exits in the same breath, and a queued
    /// write would be thrown away with the process before it ever reached the disk.
    /// </summary>
    public static void Write(string message)
    {
        try
        {
            Directory.CreateDirectory(Identity.AppDataDirectory);
            RotateWhenFull();
            File.AppendAllText(FilePath, $"{Timestamp()}  {message}\n", new UTF8Encoding(false));
        }
        catch (Exception)
        {
            // Said once, here: a log is never worth an error the app has to handle.
        }
    }

    private static void RotateWhenFull()
    {
        var current = new FileInfo(FilePath);
        if (!current.Exists || current.Length < MaximumLogBytes)
        {
            return;
        }

        File.Delete(PreviousFilePath);
        current.MoveTo(PreviousFilePath);
    }

    /// <summary>
    /// One shape, and the shape that sorts: a log is read down the page and grepped by date, and a
    /// stamp that follows the reader's locale does neither. Local time rather than UTC, because the
    /// question asked of this file is always "what happened when I was there".
    /// </summary>
    private static string Timestamp() => DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);
}
