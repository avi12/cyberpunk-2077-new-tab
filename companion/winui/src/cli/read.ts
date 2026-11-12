import { indentJson } from "../core/payload.ts";
import type { CliOutput } from "./environment.ts";

export interface ReadPort {
  journeys(): { toJson(options: { version: null }): string };
  tips(): { toJson(options: { version: null }): string };
}

export function printJourneys({ output, read }: {
  output: CliOutput;
  read: ReadPort;
}) {
  output.line(indentJson(read.journeys().toJson({ version: null })));
  return 0;
}

export function printTips({ output, read }: {
  output: CliOutput;
  read: ReadPort;
}) {
  output.line(indentJson(read.tips().toJson({ version: null })));
  return 0;
}
