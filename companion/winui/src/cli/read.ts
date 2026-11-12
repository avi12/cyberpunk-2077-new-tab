import { indentJson } from "../core/payload.ts";
import type { CliOutput } from "./environment.ts";

export interface ReadPort {
  journeys(): { toJson(): string };
  tips(): { toJson(): string };
}

export function printJourneys({ output, read }: {
  output: CliOutput;
  read: ReadPort;
}) {
  output.line(indentJson(read.journeys().toJson()));
  return 0;
}

export function printTips({ output, read }: {
  output: CliOutput;
  read: ReadPort;
}) {
  output.line(indentJson(read.tips().toJson()));
  return 0;
}
