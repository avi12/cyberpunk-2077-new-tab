import { runProgram } from "./app/run-program.ts";

const FIRST_ARGUMENT = 2;

const EXIT_CODE = await runProgram({
  args: process.argv.slice(FIRST_ARGUMENT),
  directory: import.meta.dirname
});
process.exitCode = EXIT_CODE;
process.stdout.write("", () => process.exit(EXIT_CODE));
