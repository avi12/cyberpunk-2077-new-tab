using System;

namespace CyberJourneys;

internal sealed class SqliteStatement(IntPtr preparedStatement) : IDisposable
{
    private IntPtr handle = preparedStatement;

    /// <summary>True while there is a row to read out of the columns.</summary>
    public bool Step() => SqliteInterop.Step(handle) == SqliteInterop.Row;

    /// <summary>
    /// A signed 64-bit column, read as one. Edge's snapshot time is a filetime in microseconds,
    /// which is exactly what this holds and what a double could not.
    /// </summary>
    public long ReadInteger(int column) => SqliteInterop.ColumnInteger(handle, column);

    /// <summary>
    /// The byte count is asked for after the text, not before: SQLite converts the column on the
    /// first call and only then knows how long the result is.
    /// </summary>
    public string ReadText(int column)
    {
        var text = SqliteInterop.ColumnText(handle, column);

        return SqliteInterop.FromUtf8(text, SqliteInterop.ColumnByteCount(handle, column));
    }

    public void Dispose()
    {
        if (handle == IntPtr.Zero)
        {
            return;
        }

        _ = SqliteInterop.Finalize(handle);
        handle = IntPtr.Zero;
    }
}
