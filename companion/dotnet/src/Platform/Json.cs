using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// Just enough JSON for the payloads that cross this app's boundary, and no library to carry for it.
///
/// A member's value is kept as the exact text it was parsed from rather than as a decoded tree, so
/// the journeys array Edge wrote is handed to the extension character for character. Nothing this
/// app does not itself read is re-typed through a number or a string on the way out, which is the
/// one way a pass-through can quietly change what it passes through.
/// </summary>
internal static class Json
{
    private const int HexDigitsInEscape = 4;
    private const string NullLiteral = "null";
    private const string TrueLiteral = "true";
    private const string EmptyArrayLiteral = "[]";
    private const int IndentWidth = 2;

    /// <summary>How deep a document may nest before it is refused rather than taking the stack out.</summary>
    private const int MaximumDepth = 64;

    private static readonly Dictionary<string, string> NoMembers = new(StringComparer.Ordinal);

    /// <summary>
    /// The members of a document's root object, each mapped to its raw text. A document whose root is
    /// not an object has no members to read, which is what asking one for a field already means.
    /// </summary>
    public static Dictionary<string, string> ReadRootObject(string text)
    {
        var cursor = new Cursor(text);
        if (!cursor.IsNext('{'))
        {
            cursor.SkipValue();
            cursor.ExpectEnd();

            return NoMembers;
        }

        var members = cursor.ReadObjectMembers();
        cursor.ExpectEnd();

        return members;
    }

    /// <summary>A member that is a string, decoded; null when it is anything else or absent.</summary>
    public static string? TextMember(Dictionary<string, string> members, string name)
    {
        var raw = RawMember(members, name);

        return raw.Length > 0 && raw[0] == '"' ? Unescape(raw) : null;
    }

    /// <summary>A member that is a string, as written; the null literal when it is anything else.</summary>
    public static string RawTextMember(Dictionary<string, string> members, string name)
    {
        var raw = RawMember(members, name);

        return raw.Length > 0 && raw[0] == '"' ? raw : NullLiteral;
    }

    /// <summary>
    /// A member that is an object, read into its own members; no members when it is anything else or
    /// absent. What makes a nested document readable without decoding the whole of it: each step down
    /// parses one level and hands back the next as text.
    /// </summary>
    public static Dictionary<string, string> ObjectMember(Dictionary<string, string> members, string name)
    {
        var raw = RawMember(members, name);

        return raw.Length > 0 && raw[0] == '{' ? ReadRootObject(raw) : NoMembers;
    }

    /// <summary>A member that is the true literal. Anything else, absent included, is false.</summary>
    public static bool IsTrueMember(Dictionary<string, string> members, string name)
        => RawMember(members, name) == TrueLiteral;

    /// <summary>A member that is an array, as written; an empty array when it is anything else.</summary>
    public static string RawArrayMember(Dictionary<string, string> members, string name)
    {
        var raw = RawMember(members, name);

        return raw.Length > 0 && raw[0] == '[' ? raw : EmptyArrayLiteral;
    }

    private static string RawMember(Dictionary<string, string> members, string name)
        => members.TryGetValue(name, out var raw) ? raw : "";

    /// <summary>One `"name":value` pair, where the value is already JSON.</summary>
    public static string Member(string name, string rawJson) => $"{Quote(name)}:{rawJson}";

    /// <summary>The members wrapped into an object, in the order they were given.</summary>
    public static string Object(IEnumerable<string> members) => "{" + string.Join(",", members) + "}";

    /// <summary>A string as a JSON string literal, quotes included.</summary>
    public static string Quote(string value)
    {
        var builder = new StringBuilder(value.Length + 2).Append('"');
        foreach (var character in value)
        {
            AppendEscaped(builder, character);
        }

        return builder.Append('"').ToString();
    }

    /// <summary>
    /// The few characters JSON insists on, and everything else written as itself. Appended rather
    /// than returned, because all but a handful of characters are themselves - and returning a string
    /// for each of those is one allocation per character of every string this app writes.
    /// </summary>
    private static void AppendEscaped(StringBuilder builder, char character)
    {
        var escape = character switch
        {
            '"' => "\\\"",
            '\\' => "\\\\",
            '\n' => "\\n",
            '\r' => "\\r",
            '\t' => "\\t",
            '\b' => "\\b",
            '\f' => "\\f",
            < ' ' => "\\u" + ((int)character).ToString("x4", CultureInfo.InvariantCulture),
            _ => null
        };

        if (escape is null)
        {
            builder.Append(character);

            return;
        }

        builder.Append(escape);
    }

    /// <summary>
    /// The same document laid out the way JSON.stringify(value, null, 2) lays one out, so what a
    /// person reads out of this app's console is what the Node app printed for years.
    /// </summary>
    public static string Indent(string json)
    {
        var builder = new StringBuilder(json.Length);
        var depth = 0;
        for (var index = 0; index < json.Length; index++)
        {
            var character = json[index];
            if (IsWhitespace(character))
            {
                continue;
            }

            if (character == '"')
            {
                var end = EndOfString(json, index);
                builder.Append(json, index, end - index);
                index = end - 1;
                continue;
            }

            if (character is '{' or '[')
            {
                index = AppendOpening(builder, json, index, ref depth);
                continue;
            }

            if (character is '}' or ']')
            {
                depth--;
                AppendLineStart(builder, depth).Append(character);
                continue;
            }

            if (character == ',')
            {
                AppendLineStart(builder.Append(','), depth);
                continue;
            }

            builder.Append(character == ':' ? ": " : character.ToString());
        }

        return builder.ToString();
    }

    /// <summary>An empty object or array stays on its one line, as JSON.stringify leaves it.</summary>
    private static int AppendOpening(StringBuilder builder, string json, int index, ref int depth)
    {
        var next = NextMeaningful(json, index + 1);
        if (next < json.Length && json[next] is '}' or ']')
        {
            builder.Append(json[index]).Append(json[next]);

            return next;
        }

        depth++;
        AppendLineStart(builder.Append(json[index]), depth);

        return index;
    }

    private static StringBuilder AppendLineStart(StringBuilder builder, int depth)
        => builder.Append('\n').Append(' ', depth * IndentWidth);

    private static int NextMeaningful(string json, int index)
    {
        while (index < json.Length && IsWhitespace(json[index]))
        {
            index++;
        }

        return index;
    }

    private static int EndOfString(string json, int index)
    {
        for (var scan = index + 1; scan < json.Length; scan++)
        {
            if (json[scan] == '\\')
            {
                scan++;
                continue;
            }

            if (json[scan] == '"')
            {
                return scan + 1;
            }
        }

        throw new FormatException("a JSON string was never closed");
    }

    private static string Unescape(string rawString)
    {
        var builder = new StringBuilder(rawString.Length);
        for (var index = 1; index < rawString.Length - 1; index++)
        {
            if (rawString[index] != '\\')
            {
                builder.Append(rawString[index]);
                continue;
            }

            index++;
            if (rawString[index] != 'u')
            {
                builder.Append(Unescaped(rawString[index]));
                continue;
            }

            builder.Append((char)int.Parse(
                rawString.AsSpan(index + 1, HexDigitsInEscape),
                NumberStyles.HexNumber,
                CultureInfo.InvariantCulture
            ));
            index += HexDigitsInEscape;
        }

        return builder.ToString();
    }

    private static char Unescaped(char escape) => escape switch
    {
        'n' => '\n',
        'r' => '\r',
        't' => '\t',
        'b' => '\b',
        'f' => '\f',
        _ => escape
    };

    private static bool IsWhitespace(char character) => character is ' ' or '\t' or '\n' or '\r';

    /// <summary>A walk through one document, handing back the text each value was written as.</summary>
    private sealed class Cursor(string text)
    {
        private int index;
        private int depth;

        public bool IsNext(char expected)
        {
            SkipWhitespace();

            return index < text.Length && text[index] == expected;
        }

        public void ExpectEnd()
        {
            SkipWhitespace();
            if (index >= text.Length)
            {
                return;
            }

            throw Malformed();
        }

        public Dictionary<string, string> ReadObjectMembers()
        {
            Expect('{');
            var members = new Dictionary<string, string>(StringComparer.Ordinal);
            if (IsNext('}'))
            {
                Take();

                return members;
            }

            while (true)
            {
                var name = Unescape(ReadStringSpan());
                Expect(':');
                members[name] = ReadValue();
                if (TakeSeparator('}') == '}')
                {
                    return members;
                }
            }
        }

        public void SkipValue()
        {
            SkipWhitespace();
            if (index >= text.Length)
            {
                throw Malformed();
            }

            if (text[index] == '"')
            {
                ReadStringSpan();
                return;
            }

            if (text[index] == '{')
            {
                SkipObject();
                return;
            }

            if (text[index] == '[')
            {
                SkipArray();
                return;
            }

            SkipLiteral();
        }

        private string ReadValue()
        {
            SkipWhitespace();
            var start = index;
            SkipValue();

            return text[start..index];
        }

        private void SkipObject()
        {
            Enter();
            Expect('{');
            if (IsNext('}'))
            {
                Take();
                Leave();
                return;
            }

            while (true)
            {
                ReadStringSpan();
                Expect(':');
                SkipValue();
                if (TakeSeparator('}') == '}')
                {
                    Leave();
                    return;
                }
            }
        }

        private void SkipArray()
        {
            Enter();
            Expect('[');
            if (IsNext(']'))
            {
                Take();
                Leave();
                return;
            }

            while (true)
            {
                SkipValue();
                if (TakeSeparator(']') == ']')
                {
                    Leave();
                    return;
                }
            }
        }

        /// <summary>Whatever ends the entry: the closing bracket, or the comma before the next one.</summary>
        private char TakeSeparator(char closing)
        {
            SkipWhitespace();
            var separator = Take();
            if (separator != closing && separator != ',')
            {
                throw Malformed();
            }

            return separator;
        }

        private string ReadStringSpan()
        {
            SkipWhitespace();
            var start = index;
            Expect('"');
            while (true)
            {
                var character = Take();
                if (character == '\\')
                {
                    Take();
                    continue;
                }

                if (character == '"')
                {
                    return text[start..index];
                }
            }
        }

        private void SkipLiteral()
        {
            var start = index;
            while (index < text.Length && IsLiteral(text[index]))
            {
                index++;
            }

            if (index != start)
            {
                return;
            }

            throw Malformed();
        }

        private static bool IsLiteral(char character)
            => character is >= '0' and <= '9' or >= 'a' and <= 'z' or '-' or '+' or '.' or 'E';

        private void SkipWhitespace()
        {
            while (index < text.Length && IsWhitespace(text[index]))
            {
                index++;
            }
        }

        private char Take()
        {
            if (index >= text.Length)
            {
                throw Malformed();
            }

            return text[index++];
        }

        private void Expect(char expected)
        {
            SkipWhitespace();
            if (Take() == expected)
            {
                return;
            }

            throw Malformed();
        }

        private void Enter()
        {
            depth++;
            if (depth <= MaximumDepth)
            {
                return;
            }

            throw new FormatException($"JSON nested deeper than {MaximumDepth} levels");
        }

        private void Leave() => depth--;

        private FormatException Malformed() => new($"malformed JSON at offset {index}");
    }
}
