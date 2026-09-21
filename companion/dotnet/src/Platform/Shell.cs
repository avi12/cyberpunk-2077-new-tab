using System;
using System.Diagnostics;

namespace CyberpunkJourneys;

/// <summary>
/// Every way this app starts something else, which was six `ProcessStartInfo` blocks in four files
/// before it was one.
///
/// They are not the same call with different arguments: each of the three below sets `UseShellExecute`
/// deliberately and for a different reason, and the reasons are the whole of why this file exists.
/// Written out once, a fourth caller cannot quietly pick the wrong one - which is what happened to
/// the tray start, where the flag is the difference between an app that outlives the console that
/// asked for it and a `start` command that never appears to finish.
///
/// Nothing here is waited on or believed in. A target the shell will not open is a line in the log,
/// never an app that fell over: none of these is the thing the caller was actually doing.
/// </summary>
internal static class Shell
{
    /// <summary>
    /// A link, a file or a folder handed to whatever Windows opens it with. The shell is the one
    /// thing that knows, so it is asked rather than guessed at.
    /// </summary>
    public static void Open(string target) => Start(
        new ProcessStartInfo(target) { UseShellExecute = true },
        target
    );

    /// <summary>
    /// A file shown where it lives, with Explorer selecting it. Not `Open`: opening a log means
    /// launching whatever claims `.log`, and what is wanted is to be shown where it is.
    /// </summary>
    public static void Reveal(string filePath) => Start(
        new ProcessStartInfo("explorer.exe", $"/select,\"{filePath}\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true
        },
        filePath
    );

    /// <summary>
    /// This app again, with a word, detached from whoever asked.
    ///
    /// `UseShellExecute` is the load-bearing part: started as a child it would inherit the calling
    /// console's pipes and hold them open for as long as it ran, which reads to whoever typed the
    /// command as a `start` that never finishes. The point of the thing being started is to still be
    /// there tomorrow, so it is handed to the shell rather than parented here.
    /// </summary>
    public static void Start(string executable, string argument) => Start(
        new ProcessStartInfo
        {
            FileName = executable,
            Arguments = argument,
            UseShellExecute = true
        },
        $"{executable} {argument}"
    );

    static void Start(ProcessStartInfo start, string described)
    {
        try
        {
            Process.Start(start);
        }
        catch (Exception error)
        {
            Log.Write($"could not start {described} - {error.Message}");
        }
    }
}
