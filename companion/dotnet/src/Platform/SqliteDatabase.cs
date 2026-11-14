using System;

namespace CyberJourneys;

internal sealed class SqliteDatabase : IDisposable
{
    private IntPtr handle;

    public SqliteDatabase(string filePath, int flags)
    {
        var opened = SqliteInterop.Open(
            SqliteInterop.ToNullTerminatedUtf8(filePath),
            out handle,
            flags,
            IntPtr.Zero
        );
        if (opened == SqliteInterop.Ok)
        {
            return;
        }

        var message = SqliteInterop.FromNullTerminatedUtf8(SqliteInterop.ErrorMessage(handle));
        Dispose();

        throw new InvalidOperationException($"could not open {filePath} - {message} ({opened})");
    }

    public SqliteStatement Prepare(string sql)
    {
        var utf8Sql = SqliteInterop.ToNullTerminatedUtf8(sql);
        var prepared = SqliteInterop.Prepare(handle, utf8Sql, utf8Sql.Length, out var statement, out _);
        if (prepared == SqliteInterop.Ok)
        {
            return new SqliteStatement(statement);
        }

        throw new InvalidOperationException(
            $"could not prepare the query - {SqliteInterop.FromNullTerminatedUtf8(SqliteInterop.ErrorMessage(handle))}"
        );
    }

    public void Dispose()
    {
        if (handle == IntPtr.Zero)
        {
            return;
        }

        _ = SqliteInterop.Close(handle);
        handle = IntPtr.Zero;
    }
}
