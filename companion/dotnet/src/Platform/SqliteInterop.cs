using System;
using System.Runtime.InteropServices;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// SQLite, borrowed rather than shipped.
///
/// `winsqlite3.dll` is part of Windows and sits in System32 on every machine this app runs on, so
/// reading Edge's database costs no bundled native binary and no package to restore. It exports the
/// ordinary C API under the ordinary names, which is all this needs.
/// </summary>
internal static class SqliteInterop
{
    public const int Ok = 0;
    public const int Row = 100;

    /// <summary>
    /// How the live database is opened: a write-ahead log is built for readers alongside the writer,
    /// and asking for nothing more than reading is what keeps this out of Edge's way.
    /// </summary>
    public const int OpenReadOnly = 0x00000001;

    /// <summary>
    /// How a copy is opened, because a database copied together with its write-ahead log has to be
    /// recovered before it can be read, and recovery is a write.
    /// </summary>
    public const int OpenReadWrite = 0x00000002;

    public const int OpenCreate = 0x00000004;

    private const string Library = "winsqlite3.dll";

    [DllImport(Library, EntryPoint = "sqlite3_open_v2", CallingConvention = CallingConvention.Cdecl)]
    public static extern int Open(byte[] utf8FilePath, out IntPtr database, int flags, IntPtr virtualFileSystem);

    [DllImport(Library, EntryPoint = "sqlite3_close_v2", CallingConvention = CallingConvention.Cdecl)]
    public static extern int Close(IntPtr database);

    [DllImport(Library, EntryPoint = "sqlite3_prepare_v2", CallingConvention = CallingConvention.Cdecl)]
    public static extern int Prepare(
        IntPtr database,
        byte[] utf8Sql,
        int sqlByteCount,
        out IntPtr statement,
        out IntPtr unusedTail
    );

    [DllImport(Library, EntryPoint = "sqlite3_step", CallingConvention = CallingConvention.Cdecl)]
    public static extern int Step(IntPtr statement);

    [DllImport(Library, EntryPoint = "sqlite3_finalize", CallingConvention = CallingConvention.Cdecl)]
    public static extern int Finalize(IntPtr statement);

    [DllImport(Library, EntryPoint = "sqlite3_column_int64", CallingConvention = CallingConvention.Cdecl)]
    public static extern long ColumnInteger(IntPtr statement, int column);

    [DllImport(Library, EntryPoint = "sqlite3_column_text", CallingConvention = CallingConvention.Cdecl)]
    public static extern IntPtr ColumnText(IntPtr statement, int column);

    [DllImport(Library, EntryPoint = "sqlite3_column_bytes", CallingConvention = CallingConvention.Cdecl)]
    public static extern int ColumnByteCount(IntPtr statement, int column);

    [DllImport(Library, EntryPoint = "sqlite3_errmsg", CallingConvention = CallingConvention.Cdecl)]
    public static extern IntPtr ErrorMessage(IntPtr database);

    public static byte[] ToNullTerminatedUtf8(string value)
    {
        var bytes = new byte[Encoding.UTF8.GetByteCount(value) + 1];
        Encoding.UTF8.GetBytes(value, 0, value.Length, bytes, 0);

        return bytes;
    }

    public static string FromNullTerminatedUtf8(IntPtr text)
    {
        if (text == IntPtr.Zero)
        {
            return "";
        }

        var length = 0;
        while (Marshal.ReadByte(text, length) != 0)
        {
            length++;
        }

        return FromUtf8(text, length);
    }

    /// <summary>
    /// Decoded straight out of SQLite's own memory. Copying it into a managed array first would mean
    /// holding a snapshot of Edge's journeys twice over on the way to holding it once - and that
    /// column is measured in megabytes.
    /// </summary>
    public static string FromUtf8(IntPtr text, int byteCount)
        => text == IntPtr.Zero || byteCount <= 0 ? "" : Marshal.PtrToStringUTF8(text, byteCount);
}
