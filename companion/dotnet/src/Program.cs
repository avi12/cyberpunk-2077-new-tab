using System;
using System.Collections.Generic;
using System.Text;

namespace CyberpunkJourneys;

/// <summary>
/// The app's front door.
///
///   cyberpunk-journeys host        answer one native messaging request on stdin, the way Edge asks
///   cyberpunk-journeys read        print the journeys it would hand over, as JSON
///   cyberpunk-journeys read-tips   print the Copilot tips it would hand over, as JSON
///
/// The install, status, start, stop and run commands are still the Node app's; this is the half of
/// the port that reads Edge and answers it.
/// </summary>
internal static class Program
{
    /// <summary>
    /// Chromium spawns a host with the calling extension's origin as its first argument. Reading it
    /// as "be a host" is what lets Edge be pointed straight at this executable, with no launcher
    /// script in between to add the word.
    /// </summary>
    const string ExtensionOriginPrefix = "chrome-extension://";

    static readonly Dictionary<string, Func<int>> Commands = new(StringComparer.Ordinal)
    {
        ["host"] = Host.Run,
        ["read"] = () => Print(Journeys.Read("")),
        ["read-tips"] = () => Print(Tips.Read(""))
    };

    static int Main(string[] arguments)
    {
        var command = CommandFrom(arguments);
        if (!Commands.TryGetValue(command, out var run))
        {
            Console.Error.WriteLine(
                $"unknown command \"{command}\" - expected one of: {string.Join(", ", Commands.Keys)}"
            );

            return 1;
        }

        return RunOrReport(run);
    }

    static string CommandFrom(string[] arguments)
    {
        if (arguments.Length == 0)
        {
            return "";
        }

        return arguments[0].StartsWith(ExtensionOriginPrefix, StringComparison.Ordinal)
            ? "host"
            : arguments[0];
    }

    static int RunOrReport(Func<int> run)
    {
        try
        {
            return run();
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);

            return 1;
        }
    }

    /// <summary>
    /// UTF-8, and a bare newline: what Edge stored is full of text no code page holds, and this is
    /// output someone is going to pipe into a file or a diff.
    /// </summary>
    static int Print(Payload payload)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.Write(payload.ToIndentedJson() + "\n");

        return 0;
    }
}
