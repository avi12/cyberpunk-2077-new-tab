using System;
using System.Diagnostics;
using System.IO;

namespace CyberpunkJourneys;

/// <summary>
/// Asking the host Edge would actually spawn what version it is.
///
/// The app in this folder and the app registered with Edge are not the same thing. Installed from
/// its package, the registered executable belongs to whatever build the Store last put there, and an
/// update can replace it without this copy hearing a word - so the only honest way to report the
/// running host's version is to start the registered one the way Edge does and ask it.
/// </summary>
internal static class RegisteredHost
{
    /// <summary>Long enough for a cold start behind an app execution alias, short enough to never feel stuck.</summary>
    const int ReplyTimeoutMilliseconds = 5000;

    /// <summary>The version it reported, or the reason it could not be asked - never both, never neither.</summary>
    public static (string Version, string Error) AskVersion(string registeredManifestPath)
    {
        var (launcher, error) = RegisteredLauncher(registeredManifestPath);
        if (error.Length > 0)
        {
            return ("", error);
        }

        using var host = Start(launcher);
        if (host is null)
        {
            return ("", "the host would not start");
        }

        NativeMessage.Write(host.StandardInput.BaseStream, $"{{{Json.Quote("kind")}:{Json.Quote(RequestKind.Version)}}}");

        var reply = ReadReply(host);
        if (!host.HasExited)
        {
            host.Kill();
        }

        return reply;
    }

    /// <summary>What Edge would run, read out of the registered manifest rather than recomputed here.</summary>
    static (string Launcher, string Error) RegisteredLauncher(string manifestPath)
    {
        if (manifestPath.Length == 0)
        {
            return ("", "nothing is registered with Edge");
        }

        if (!File.Exists(manifestPath))
        {
            return ("", "the registered manifest is gone");
        }

        var launcher = LauncherFromManifest(manifestPath);
        if (launcher.Length == 0)
        {
            return ("", "the registered manifest names no launcher");
        }

        if (!File.Exists(launcher))
        {
            return ("", $"the launcher it names is gone - {launcher}");
        }

        return (launcher, "");
    }

    static string LauncherFromManifest(string manifestPath)
    {
        try
        {
            return Json.TextMember(Json.ReadRootObject(File.ReadAllText(manifestPath)), "path") ?? "";
        }
        catch (Exception)
        {
            return "";
        }
    }

    /// <summary>
    /// Started the way Edge starts it, and told what it is: Edge names the calling extension's origin,
    /// and a probe has no origin to give, so it says `host` outright. Saying nothing would leave the
    /// executable to guess - and an executable that guesses wrong here spawns another copy of whatever
    /// it guessed, which is a loop with no end.
    ///
    /// A batch file is not something Windows can execute on its own, and an install from an older
    /// build of this app registered one - so whatever the manifest names is started the way its own
    /// kind is started, rather than the way this build happens to write them today.
    /// </summary>
    static Process? Start(string launcher)
    {
        var isBatch = launcher.EndsWith(".bat", StringComparison.OrdinalIgnoreCase)
            || launcher.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase);

        var start = new ProcessStartInfo
        {
            FileName = isBatch ? "cmd.exe" : launcher,
            Arguments = isBatch ? $"/c \"\"{launcher}\"\"" : Command.Host,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };

        try
        {
            return Process.Start(start);
        }
        catch (Exception)
        {
            return null;
        }
    }

    /// <summary>
    /// The wait is bounded, because never answering is the one result a caller cannot act on. The
    /// read runs on its own thread rather than a task, so a host that says nothing at all is walked
    /// away from instead of waited on.
    /// </summary>
    static (string Version, string Error) ReadReply(Process host)
    {
        var reply = "";
        var reader = new System.Threading.Thread(() => reply = NativeMessage.ReadFirst(host.StandardOutput.BaseStream) ?? "")
        {
            IsBackground = true
        };
        reader.Start();

        if (!reader.Join(ReplyTimeoutMilliseconds))
        {
            return ("", $"the host did not answer within {ReplyTimeoutMilliseconds}ms");
        }

        return VersionFrom(reply);
    }

    static (string Version, string Error) VersionFrom(string reply)
    {
        if (reply.Length == 0)
        {
            return ("", "the host answered nothing");
        }

        try
        {
            var version = Json.TextMember(Json.ReadRootObject(reply), "version");

            return version is null
                ? ("", "the host answered nothing a version could be read out of")
                : (version, "");
        }
        catch (FormatException)
        {
            return ("", "the host answered something that is not a message");
        }
    }
}
