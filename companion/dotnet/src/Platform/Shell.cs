using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

namespace CyberJourneys;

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
    /// Detached means two things, and `UseShellExecute` only gives the first: started as a plain
    /// child it would inherit the calling console's pipes and hold them open for as long as it ran,
    /// which reads to whoever typed the command as a `start` that never finishes. The second is the
    /// caller's job object. A terminal, an IDE or an agent that runs commands in a kill-on-close job
    /// takes every descendant down when it exits, and shell execution does not leave the job - so the
    /// app is made Explorer's child instead, exactly as if it had been started from the Start menu,
    /// and only falls back to shell execution when there is no Explorer to ask.
    /// </summary>
    public static void Start(string executable, string argument)
    {
        if (StartUnderExplorer(executable, argument))
        {
            return;
        }

        Start(
            new ProcessStartInfo
            {
                FileName = executable,
                Arguments = argument,
                UseShellExecute = true
            },
            $"{executable} {argument}"
        );
    }

    private static unsafe bool StartUnderExplorer(string executable, string argument)
    {
        var isExplorerFound = Interop.GetWindowThreadProcessId(Interop.GetShellWindow(), out var explorerId) != 0;
        var explorer = isExplorerFound ? Interop.OpenProcess(Interop.ProcessCreateProcess, false, explorerId) : 0;
        if (explorer == 0)
        {
            return false;
        }

        nint attributeListSize = 0;
        Interop.InitializeProcThreadAttributeList(0, 1, 0, ref attributeListSize);
        var attributeList = Marshal.AllocHGlobal(attributeListSize);
        var commandLine = Marshal.StringToHGlobalUni($"\"{executable}\" {argument}");
        var isListReady = false;
        try
        {
            isListReady = Interop.InitializeProcThreadAttributeList(attributeList, 1, 0, ref attributeListSize);
            var isParentSet = isListReady && Interop.UpdateProcThreadAttribute(
                attributeList,
                0,
                Interop.ProcThreadAttributeParentProcess,
                (nint)(&explorer),
                sizeof(nint),
                0,
                0
            );
            if (!isParentSet)
            {
                return false;
            }

            var startupInfo = new Interop.StartupInfoEx
            {
                cb = sizeof(Interop.StartupInfoEx),
                lpAttributeList = attributeList
            };
            var isStarted = Interop.CreateProcessW(
                null,
                commandLine,
                0,
                0,
                false,
                Interop.ExtendedStartupInfoPresent,
                0,
                Path.GetDirectoryName(executable),
                ref startupInfo,
                out var process
            );
            if (!isStarted)
            {
                Log.Write($"could not start {executable} {argument} under Explorer - error {Marshal.GetLastWin32Error()}");

                return false;
            }

            Interop.CloseHandle(process.hThread);
            Interop.CloseHandle(process.hProcess);

            return true;
        }
        finally
        {
            if (isListReady)
            {
                Interop.DeleteProcThreadAttributeList(attributeList);
            }

            Marshal.FreeHGlobal(commandLine);
            Marshal.FreeHGlobal(attributeList);
            Interop.CloseHandle(explorer);
        }
    }

    private static void Start(ProcessStartInfo start, string described)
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
