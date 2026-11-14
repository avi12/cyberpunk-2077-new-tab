using System.Buffers.Binary;
using System.IO;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// The wire this app is spoken to over: each message is a little-endian uint32 byte length followed
/// by that many bytes of UTF-8 JSON (Chromium native messaging).
///
/// Both ends of it live here - the host Edge spawns, and whatever spawns a host of its own to ask
/// what version it is - so the framing and the names that may be asked for sit in one place rather
/// than being spelled out again by whoever is talking.
/// </summary>
internal static class NativeMessage
{
    private const int LengthPrefixBytes = 4;

    /// <summary>
    /// A length no real message reaches. Chromium caps what it sends far below this; the cap is here
    /// so a stray byte on the wire cannot ask for a gigabyte of memory.
    /// </summary>
    private const int MaximumMessageBytes = 64 * 1024 * 1024;

    public static void Write(Stream output, string json)
    {
        var body = Encoding.UTF8.GetBytes(json);
        output.Write(LittleEndianLength(body.Length), 0, LengthPrefixBytes);
        output.Write(body, 0, body.Length);
        output.Flush();
    }

    /// <summary>
    /// Exactly one message, or null when the stream ends or says something no message can be read
    /// out of. Never answering is the one result a caller cannot act on, so silence is reported
    /// rather than waited out.
    /// </summary>
    public static string? ReadFirst(Stream input)
    {
        var header = ReadExactly(input, LengthPrefixBytes);
        if (header is null)
        {
            return null;
        }

        var length = header[0] | (header[1] << 8) | (header[2] << 16) | (header[3] << 24);
        if (length is < 0 or > MaximumMessageBytes)
        {
            return null;
        }

        var body = ReadExactly(input, length);

        return body is null ? null : Encoding.UTF8.GetString(body);
    }

    private static byte[] LittleEndianLength(int length)
    {
        var bytes = new byte[LengthPrefixBytes];
        BinaryPrimitives.WriteInt32LittleEndian(bytes, length);

        return bytes;
    }

    /// <summary>A pipe hands over what it has, not what was asked for, so a short read is read again.</summary>
    private static byte[]? ReadExactly(Stream input, int byteCount)
    {
        var buffer = new byte[byteCount];
        var filled = 0;
        while (filled < byteCount)
        {
            var read = input.Read(buffer, filled, byteCount - filled);
            if (read <= 0)
            {
                return null;
            }

            filled += read;
        }

        return buffer;
    }
}
