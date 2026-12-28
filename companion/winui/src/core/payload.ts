import { IDENTITY } from "./identity.ts";
import { CompanionAnswerField } from "./shared.ts";

const NOT_RUNNING_ERROR = "the companion app is not running";

const INDENT_WIDTH = 2;

function member({ name, rawJson }: { name: string; rawJson: string }) {
  return `${JSON.stringify(name)}:${rawJson}`;
}

/** One answer, built in the order it is written; `ok` is always its first member */
export class Answer {
  readonly members: string[] = [];
  readonly isOk: boolean;
  readonly error: string;

  private constructor(isOk: boolean, error: string) {
    this.isOk = isOk;
    this.error = error;
    this.addBoolean({
      name: CompanionAnswerField.OK,
      isTrue: isOk
    });
  }

  static success() {
    return new Answer(true, "");
  }

  static refusal(error: string) {
    return new Answer(false, error).addText({
      name: CompanionAnswerField.ERROR,
      value: error
    });
  }

  /** `hasEdgeData: false` is how an extension tells an app that is running from a browser with nothing */
  static nothingToRead(error: string) {
    return new Answer(false, error)
      .addBoolean({
        name: CompanionAnswerField.HAS_EDGE_DATA,
        isTrue: false
      })
      .addText({
        name: CompanionAnswerField.ERROR,
        value: error
      });
  }

  static notRunning() {
    return new Answer(false, NOT_RUNNING_ERROR)
      .addBoolean({
        name: CompanionAnswerField.IS_RUNNING,
        isTrue: false
      })
      .addText({
        name: CompanionAnswerField.ERROR,
        value: NOT_RUNNING_ERROR
      });
  }

  // fallow-ignore-next-line unused-class-member -- read by host.ts, through a value fallow cannot type
  get isAppStopped() {
    return this.error === NOT_RUNNING_ERROR;
  }

  addText({ name, value }: { name: string; value: string | null }) {
    return this.addRaw({
      name,
      rawJson: value === null ? "null" : JSON.stringify(value)
    });
  }

  addBoolean({ name, isTrue }: { name: string; isTrue: boolean }) {
    return this.addRaw({
      name,
      rawJson: isTrue ? "true" : "false"
    });
  }

  /** A value that is already JSON, passed through exactly as it was read */
  addRaw({ name, rawJson }: { name: string; rawJson: string }) {
    this.members.push(
      member({
        name,
        rawJson
      })
    );

    return this;
  }

  /**
   * The framed text: `version` first (left out for `version: null`, as `read` prints it), then the members,
   * then `isLicensed` in a Store build
   */
  toJson({
    version = IDENTITY.version,
    isStoreBuild = IDENTITY.isStoreBuild
  }: {
    version?: string | null;
    isStoreBuild?: boolean;
  } = {}) {
    const versionMembers =
      version === null
        ? []
        : [
            member({
              name: CompanionAnswerField.VERSION,
              rawJson: JSON.stringify(version)
            })
          ];
    const members = [...versionMembers, ...this.members];
    if (isStoreBuild) {
      members.push(
        member({
          name: CompanionAnswerField.IS_LICENSED,
          rawJson: "true"
        })
      );
    }

    return `{${members.join(",")}}`;
  }
}

function isOpening(character: string) {
  return character === "{" || character === "[";
}

function isClosing(character: string) {
  return character === "}" || character === "]";
}

function endOfString({ json, start }: { json: string; start: number }) {
  for (let scan = start + 1; scan < json.length; scan++) {
    const isJsonScanIs2 = json[scan] === "\\";
    if (isJsonScanIs2) {
      scan++;
      continue;
    }

    const isJsonScanIs = json[scan] === '"';
    if (isJsonScanIs) {
      return scan + 1;
    }
  }

  throw new Error("a JSON string was never closed");
}

/** Two-space indentation of compact JSON, member text untouched; empty objects and arrays stay on one line */
export function indentJson(json: string) {
  let output = "";
  let depth = 0;
  for (let i = 0; i < json.length; i++) {
    const character = json.charAt(i);
    const lineStart = `\n${" ".repeat(depth * INDENT_WIDTH)}`;
    if (/\s/.test(character)) {
      continue;
    }

    const isCharacterIs2 = character === '"';
    if (isCharacterIs2) {
      const end = endOfString({
        json,
        start: i
      });
      output += json.slice(i, end);
      i = end - 1;
      continue;
    }

    if (isOpening(character)) {
      const next = json.slice(i + 1).search(/\S/);
      const closing = next < 0 ? "" : json.charAt(i + 1 + next);
      if (isClosing(closing)) {
        output += character + closing;
        i += next + 1;
        continue;
      }

      depth++;
      output += `${character}\n${" ".repeat(depth * INDENT_WIDTH)}`;
      continue;
    }

    if (isClosing(character)) {
      depth--;
      output += `\n${" ".repeat(depth * INDENT_WIDTH)}${character}`;
      continue;
    }

    const isCharacterIs = character === ",";
    if (isCharacterIs) {
      output += `,${lineStart}`;
      continue;
    }

    output += character === ":" ? ": " : character;
  }

  return output;
}
