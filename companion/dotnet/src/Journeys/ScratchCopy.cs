using System;
using System.IO;

namespace CyberJourneys;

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
