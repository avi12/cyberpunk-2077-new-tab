using System;
using System.Collections.Generic;
using System.IO;

namespace CyberJourneys;

/// <summary>
/// Saying something to whoever ran this.
///
/// The app is a windowed one, so it has no console of its own - which is what keeps the tray and the
/// host from flashing a black rectangle at the reader. Run from a terminal there is the terminal's
/// console, and attaching to it is what makes `status` and `install` answer the way any other
/// command-line tool does. Launched from the Start menu or by the package there is nothing to attach
/// to, and the same words go in a message box instead: a report nobody can read is not a report.
/// </summary>
internal static class Report
{
    /// <summary>`AttachConsole`'s way of naming the console of whoever started this process.</summary>
    private const int ParentProcess = -1;

    private static readonly List<string> Lines = [];

    private static bool? isConsoleAttached;

    /// <summary>
    /// Asked once and remembered, and asked late: the native messaging host writes binary answers to
    /// the stdout Edge handed it and must never go looking for a console at all.
    /// </summary>
    private static bool IsConsoleAttached => isConsoleAttached ??= Attach();

    public static void Line(string text)
    {
        Lines.Add(text);
        if (!IsConsoleAttached)
        {
            return;
        }

        Console.Out.WriteLine(text);
    }

    /// <summary>
    /// The end of what there was to say. In a terminal it has already been said line by line; with
    /// no terminal it is shown all at once, which is the only chance a reader gets to see it.
    /// </summary>
    public static void Finish(string title)
    {
        if (!IsConsoleAttached && Lines.Count > 0)
        {
            _ = Interop.MessageBoxW(
                0,
                string.Join(Environment.NewLine, Lines),
                title,
                Interop.MessageBoxOk | Interop.MessageBoxIconInformation
            );
        }

        Lines.Clear();
    }

    /// <summary>Something went wrong, said the same two ways for the same reason.</summary>
    public static void Failure(string title, string message)
    {
        if (IsConsoleAttached)
        {
            Console.Error.WriteLine(message);

            return;
        }

        _ = Interop.MessageBoxW(0, message, title, Interop.MessageBoxOk | Interop.MessageBoxIconError);
    }

    /// <summary>
    /// .NET works out where its output goes the first time anybody asks, and with no console at
    /// startup that answer is "nowhere" - so the streams are rebuilt over the handles the attach
    /// just produced, or everything written after it would go into the same nowhere.
    /// </summary>
    private static bool Attach()
    {
        if (!Interop.AttachConsole(ParentProcess))
        {
            return false;
        }

        Console.SetOut(new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true });
        Console.SetError(new StreamWriter(Console.OpenStandardError()) { AutoFlush = true });

        return true;
    }
}
