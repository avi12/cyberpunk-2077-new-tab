import { IDENTITY } from "./identity.ts";
import { CompanionAnswerField } from "./shared.ts";

const NOT_RUNNING_ERROR = "the companion app is not running";

const INDENT_WIDTH = 2;

/** One answer, built in the order it is written; `ok` is always its first member */
export class Answer {
  readonly members: string[] = [];
  readonly isOk: boolean;
  readonly error: string;

  /** A refusal has an `error`; `falseField` is the member that says which kind of refusal it is */
  private constructor({
    error,
    falseField
  }: {
    error?: string;
    falseField?: string;
  } = {}) {
    this.isOk = error === undefined;
    this.error = error ?? "";
    this.addBoolean({
      name: CompanionAnswerField.OK,
      isTrue: this.isOk
    });

    if (falseField) {
      this.addBoolean({
        name: falseField,
        isTrue: false
      });
    }

    if (!this.isOk) {
      this.addText({
        name: CompanionAnswerField.ERROR,
        value: this.error
      });
    }
  }

  static success() {
    return new Answer();
  }

  static refusal(error: string) {
    return new Answer({ error });
  }

  /** `hasEdgeData: false` is how an extension tells an app that is running from a browser with nothing */
  static nothingToRead(error: string) {
    return new Answer({
      error,
      falseField: CompanionAnswerField.HAS_EDGE_DATA
    });
  }

  static notRunning() {
    return new Answer({
      error: NOT_RUNNING_ERROR,
      falseField: CompanionAnswerField.IS_RUNNING
    });
  }

  // fallow-ignore-next-line unused-class-member -- read by host.ts, through a value fallow cannot type
  get isAppStopped() {
    return this.error === NOT_RUNNING_ERROR;
  }

  addText({ name, value }: { name: string; value: string | null }) {
    return this.addRaw({
      name,
      rawJson: JSON.stringify(value)
    });
  }

  addBoolean({ name, isTrue }: { name: string; isTrue: boolean }) {
    return this.addRaw({
      name,
      rawJson: String(isTrue)
    });
  }

  /** A value that is already JSON, passed through exactly as it was read */
  addRaw({ name, rawJson }: { name: string; rawJson: string }) {
    this.members.push(`${JSON.stringify(name)}:${rawJson}`);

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
    const members = [...this.members];
    if (version !== null) {
      members.unshift(`"${CompanionAnswerField.VERSION}":${JSON.stringify(version)}`);
    }

    if (isStoreBuild) {
      members.push(`"${CompanionAnswerField.IS_LICENSED}":true`);
    }

    return `{${members.join(",")}}`;
  }
}

/** A string, an empty object or array, or one other character that is not whitespace */
const JSON_TOKEN = /"[^"\\]*(?:\\.[^"\\]*)*"|\{\s*\}|\[\s*\]|\S/gs;

/** Two-space indentation of compact JSON, member text untouched; empty objects and arrays stay on one line */
export function indentJson(json: string) {
  let depth = 0;

  function newLine() {
    return `\n${" ".repeat(depth * INDENT_WIDTH)}`;
  }

  let output = "";
  for (const [token] of json.matchAll(JSON_TOKEN)) {
    switch (token) {
      case "{":
      case "[":
        depth++;
        output += token + newLine();
        break;
      case "}":
      case "]":
        depth--;
        output += newLine() + token;
        break;
      case ",":
        output += token + newLine();
        break;
      case ":":
        output += ": ";
        break;
      default:
        output += token.startsWith('"') ? token : token.replaceAll(/\s/g, "");
    }
  }

  return output;
}
