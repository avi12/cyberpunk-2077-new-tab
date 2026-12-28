const MAXIMUM_DEPTH = 64;

const ERROR_EXCERPT_LENGTH = 32;

/** The characters of a number, `true`, `false` or `null` */
const LITERAL = /[-+.E0-9a-z]+/y;

/** The members of a JSON object, each as the exact text it had in the source */
export type RawMembers = ReadonlyMap<string, string>;

function isWhitespace(character: string | undefined) {
  return character === " " || character === "\t" || character === "\n" || character === "\r";
}

function unescape(rawString: string) {
  try {
    return String(JSON.parse(rawString));
  } catch (error) {
    throw new Error(`malformed JSON string ${rawString.slice(0, ERROR_EXCERPT_LENGTH)}`, { cause: error });
  }
}

class Cursor {
  private index = 0;
  private depth = 0;
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  isNext(expected: string) {
    this.skipWhitespace();

    return this.text[this.index] === expected;
  }

  expectEnd() {
    this.skipWhitespace();

    const hasMore = this.index < this.text.length;
    if (hasMore) {
      throw this.malformed();
    }
  }

  readObjectMembers() {
    const members = new Map<string, string>();
    this.readItems({
      opening: "{",
      closing: "}",
      readItem: () => {
        const name = unescape(this.readStringSpan());
        this.expect(":");
        members.set(name, this.readValue());
      }
    });

    return members;
  }

  skipValue() {
    this.skipWhitespace();
    switch (this.text[this.index]) {
      case '"':
        this.readStringSpan();
        break;
      case "{":
        this.enter();
        this.readItems({
          opening: "{",
          closing: "}",
          readItem: () => {
            this.readStringSpan();
            this.expect(":");
            this.skipValue();
          }
        });
        this.depth--;
        break;
      case "[":
        this.enter();
        this.readItems({
          opening: "[",
          closing: "]",
          readItem: () => this.skipValue()
        });
        this.depth--;
        break;
      default:
        this.skipLiteral();
    }
  }

  private readValue() {
    this.skipWhitespace();
    const start = this.index;
    this.skipValue();

    return this.text.slice(start, this.index);
  }

  private readItems({ opening, closing, readItem }: { opening: string; closing: string; readItem: () => void }) {
    this.expect(opening);

    if (this.isNext(closing)) {
      this.take();

      return;
    }

    do {
      readItem();
    } while (this.takeSeparator(closing) === ",");
  }

  private takeSeparator(closing: string) {
    this.skipWhitespace();
    const separator = this.take();
    const isSeparator = separator === closing || separator === ",";
    if (!isSeparator) {
      throw this.malformed();
    }

    return separator;
  }

  private readStringSpan() {
    this.skipWhitespace();
    const start = this.index;
    this.expect('"');
    while (true) {
      switch (this.take()) {
        case "\\":
          this.take();
          break;
        case '"':
          return this.text.slice(start, this.index);
      }
    }
  }

  private skipLiteral() {
    LITERAL.lastIndex = this.index;

    if (!LITERAL.test(this.text)) {
      throw this.malformed();
    }

    this.index = LITERAL.lastIndex;
  }

  private skipWhitespace() {
    while (isWhitespace(this.text[this.index])) {
      this.index++;
    }
  }

  private take() {
    const character = this.text[this.index];
    if (!character) {
      throw this.malformed();
    }

    this.index++;

    return character;
  }

  private expect(expected: string) {
    this.skipWhitespace();

    const isExpected = this.take() === expected;
    if (!isExpected) {
      throw this.malformed();
    }
  }

  private enter() {
    this.depth++;

    const isTooDeep = this.depth > MAXIMUM_DEPTH;
    if (isTooDeep) {
      throw new Error(`JSON nested deeper than ${MAXIMUM_DEPTH} levels`);
    }
  }

  private malformed() {
    return new Error(`malformed JSON at offset ${this.index}`);
  }
}

/** The members of a JSON object as raw text; any other root is validated and has none; throws on malformed JSON */
export function readRootObject(text: string) {
  const cursor = new Cursor(text);
  if (!cursor.isNext("{")) {
    cursor.skipValue();
    cursor.expectEnd();

    return new Map<string, string>();
  }

  const members = cursor.readObjectMembers();
  cursor.expectEnd();

  return members;
}

/** A string member, unescaped, or undefined when the member is absent or not a string */
export function textMember({ members, name }: { members: RawMembers; name: string }) {
  const raw = members.get(name);

  return raw?.startsWith('"') ? unescape(raw) : undefined;
}

/** A string member as the exact source text, or `null` */
export function rawTextMember({ members, name }: { members: RawMembers; name: string }) {
  const raw = members.get(name);

  return raw?.startsWith('"') ? raw : "null";
}

/** An array member as the exact source text, or `[]` */
export function rawArrayMember({ members, name }: { members: RawMembers; name: string }) {
  const raw = members.get(name);

  return raw?.startsWith("[") ? raw : "[]";
}

export function objectMember({ members, name }: { members: RawMembers; name: string }) {
  const raw = members.get(name);

  return raw?.startsWith("{") ? readRootObject(raw) : new Map<string, string>();
}

export function isTrueMember({ members, name }: { members: RawMembers; name: string }) {
  return members.get(name) === "true";
}
