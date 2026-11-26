// The worker side of the dev server's protocol: one JSON request per stdin line, one reply line each.
// The libraries a worker loads write progress to stdout, so that is rerouted to stderr and the reply
// lines use the saved original.
import process from "node:process";
import { createInterface } from "node:readline";

const writeReply = process.stdout.write.bind(process.stdout);
process.stdout.write = (...parts) => process.stderr.write(...parts);
console.log = console.error;
console.info = console.error;

async function answer({ handlers, line }) {
  try {
    const request = JSON.parse(line);

    return {
      type: "done",
      result: await handlers[request.command](request)
    };
  } catch (error) {
    return {
      type: "failed",
      message: String(error?.stack ?? error)
    };
  }
}

/** Resolves once stdin ends, which is the dev server's cue to clean up. */
export async function serveRequests(handlers) {
  for await (const line of createInterface({ input: process.stdin })) {
    const reply = await answer({
      handlers,
      line
    });
    writeReply(`${JSON.stringify(reply)}\n`);
  }
}
