const MAXIMUM_DEPTH = 64;

const EMPTY_ARRAY_LITERAL = "[]";

const NULL_LITERAL = "null";

const TRUE_LITERAL = "true";

const LITERAL_PUNCTUATION = "-+.E";

const ERROR_EXCERPT_LENGTH = 32;

/** The members of a JSON object, each as the exact text it had in the source */
export type RawMembers = ReadonlyMap<string, string>;

function isWhitespace(character: string | undefined) {
  return character === " " || character === "\t" || character === "\n" || character === "\r";
}

function isLiteral(character: string | undefined) {
  const isCharacterIsMissing2 = character === undefined;
  if (isCharacterIsMissing2) {
    return false;
  }

  const isDigit = character >= "0" && character <= "9";
  const isLowercase = character >= "a" && character <= "z";

  return isDigit || isLowercase || LITERAL_PUNCTUATION.includes(character);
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

    const isIndexBelowTextLength = this.index < this.text.length;
    if (isIndexBelowTextLength) {
      throw this.malformed();
    }
  }

  readObjectMembers() {
    this.expect("{");
    const members = new Map<string, string>();
    if (this.isNext("}")) {
      this.take();

      return members;
    }

    while (true) {
      const name = unescape(this.readStringSpan());
      this.expect(":");
      members.set(name, this.readValue());

      const isTakeSeparatorIs3 = this.takeSeparator("}") === "}";
      if (isTakeSeparatorIs3) {
        return members;
      }
    }
  }

  skipValue() {
    this.skipWhitespace();
    const first = this.text[this.index];
    const isFirstIsMissing = first === undefined;
    if (isFirstIsMissing) {
      throw this.malformed();
    }

    const isFirstIs3 = first === "\"";
    if (isFirstIs3) {
      this.readStringSpan();

      return;
    }

    const isFirstIs2 = first === "{";
    if (isFirstIs2) {
      this.skipObject();

      return;
    }

    const isFirstIs = first === "[";
    if (isFirstIs) {
      this.skipArray();

      return;
    }

    this.skipLiteral();
  }

  private readValue() {
    this.skipWhitespace();
    const start = this.index;
    this.skipValue();

    return this.text.slice(start, this.index);
  }

  private skipObject() {
    this.enter();
    this.expect("{");

    if (this.isNext("}")) {
      this.take();
      this.depth--;

      return;
    }

    while (true) {
      this.readStringSpan();
      this.expect(":");
      this.skipValue();

      const isTakeSeparatorIs2 = this.takeSeparator("}") === "}";
      if (isTakeSeparatorIs2) {
        this.depth--;

        return;
      }
    }
  }

  private skipArray() {
    this.enter();
    this.expect("[");

    if (this.isNext("]")) {
      this.take();
      this.depth--;

      return;
    }

    while (true) {
      this.skipValue();

      const isTakeSeparatorIs = this.takeSeparator("]") === "]";
      if (isTakeSeparatorIs) {
        this.depth--;

        return;
      }
    }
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
    this.expect("\"");
    while (true) {
      const character = this.take();
      const isCharacterIs2 = character === "\\";
      if (isCharacterIs2) {
        this.take();
        continue;
      }

      const isCharacterIs = character === "\"";
      if (isCharacterIs) {
        return this.text.slice(start, this.index);
      }
    }
  }

  private skipLiteral() {
    const start = this.index;
    while (isLiteral(this.text[this.index])) {
      this.index++;
    }

    const isIndexIsStart = this.index === start;
    if (isIndexIsStart) {
      throw this.malformed();
    }
  }

  private skipWhitespace() {
    while (isWhitespace(this.text[this.index])) {
      this.index++;
    }
  }

  private take() {
    const character = this.text[this.index];
    const isCharacterIsMissing = character === undefined;
    if (isCharacterIsMissing) {
      throw this.malformed();
    }

    this.index++;

    return character;
  }

  private expect(expected: string) {
    this.skipWhitespace();

    const isTakeIsnotExpected = this.take() !== expected;
    if (isTakeIsnotExpected) {
      throw this.malformed();
    }
  }

  private enter() {
    this.depth++;

    const isDepthAboveMAXIMUMDEPTH = this.depth > MAXIMUM_DEPTH;
    if (isDepthAboveMAXIMUMDEPTH) {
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

    return new Map();
  }

  const members = cursor.readObjectMembers();
  cursor.expectEnd();

  return members;
}

function rawMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  return members.get(name) ?? "";
}

/** A string member, unescaped, or undefined when the member is absent or not a string */
export function textMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  const raw = rawMember({
    members,
    name
  });

  return raw.startsWith("\"") ? unescape(raw) : undefined;
}

/** A string member as the exact source text, or `null` */
export function rawTextMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  const raw = rawMember({
    members,
    name
  });

  return raw.startsWith("\"") ? raw : NULL_LITERAL;
}

/** An array member as the exact source text, or `[]` */
export function rawArrayMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  const raw = rawMember({
    members,
    name
  });

  return raw.startsWith("[") ? raw : EMPTY_ARRAY_LITERAL;
}

export function objectMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  const raw = rawMember({
    members,
    name
  });

  return raw.startsWith("{") ? readRootObject(raw) : new Map<string, string>();
}

export function isTrueMember({ members, name }: {
  members: RawMembers;
  name: string;
}) {
  return rawMember({
    members,
    name
  }) === TRUE_LITERAL;
}
