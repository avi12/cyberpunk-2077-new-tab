import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "../..");
const CSHARP_EXECUTABLE = resolve(ROOT, "../bin/cyber-journeys.exe");
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop/";
const REAL_USER_DATA = join(process.env["LOCALAPPDATA"] ?? "", "Microsoft", "Edge", "User Data");
const TIMEOUT_MS = 10000;
const PROFILES = ["Default", "Profile 1"];
const LENGTH_PREFIX_BYTES = 4;
const MAXIMUM_INT32 = 0x7fffffff;
const MAXIMUM_UINT32 = 0xffffffff;
const TRUNCATED_LENGTH = 50;
const SHOWN_CHARACTERS = 700;
const SHOWN_ERROR_CHARACTERS = 300;
const REMOVE_RETRIES = 5;
const DECIMAL = 10;
const VERDICT_WIDTH = 5;
const TIMESTAMP = /^\S+ \S+ /;
const LOCAL_STATE = "{\"profile\":{\"info_cache\":{\"Default\":{\"name\":\"Person 1\"},"
  + "\"Profile 1\":{\"name\":\"Work\"}}}}";

const NAMES = ["csharp", "node"] as const;
type Name = typeof NAMES[number];

interface Implementation {
  command: string;
  prefix: string[];
}

const IMPLEMENTATIONS: Record<Name, Implementation> = {
  csharp: {
    command: CSHARP_EXECUTABLE,
    prefix: []
  },
  node: {
    command: process.execPath,
    prefix: [
      "--disable-warning=ExperimentalWarning",
      "--import",
      pathToFileURL(join(ROOT, "scripts/parity/tty-shim.ts")).href,
      join(ROOT, "src/main.ts")
    ]
  }
};

interface Result {
  stdout: Buffer;
  stderr: string;
  code: number | null;
  note: string;
}

interface Case {
  id: string;
  args: string[];
  input: Buffer | undefined;
  isWatch: boolean;
}

interface Sandbox {
  base: string;
  isReal: boolean;
}

function journeysFile({ userData, profile }: {
  userData: string;
  profile: string;
}) {
  return join(userData, profile, "EdgeJourneys", "EdgeJourneys.db");
}

function tipsFile({ userData, profile }: {
  userData: string;
  profile: string;
}) {
  return join(userData, profile, "Copilot Tips", "CopilotTipsCache.json");
}

function writeSyntheticProfile({ userData, profile }: {
  userData: string;
  profile: string;
}) {
  const database = new DatabaseSync(journeysFile({
    userData,
    profile
  }));
  database.exec("CREATE TABLE journeys_data(time_stamp INTEGER, journeys_data TEXT)");
  const isDefault = profile === "Default";
  const stamp = isDefault ? "13400000000000000" : "13500000000000001";
  database.exec(`INSERT INTO journeys_data VALUES (${stamp}, '[{"id":"${profile}","n":12345678901234567890}]')`);
  database.close();
  writeFileSync(
    tipsFile({
      userData,
      profile
    }),
    JSON.stringify({
      cachedAt: 1,
      tips: [{ id: profile }]
    })
  );
}

function buildSandbox() {
  const base = mkdtempSync(join(tmpdir(), "parity-"));
  const userData = join(base, "Microsoft", "Edge", "User Data");
  const realDatabase = journeysFile({
    userData: REAL_USER_DATA,
    profile: "Default"
  });
  const realTips = tipsFile({
    userData: REAL_USER_DATA,
    profile: "Default"
  });
  const isReal = existsSync(realDatabase) && existsSync(realTips);
  for (const profile of PROFILES) {
    mkdirSync(join(userData, profile, "EdgeJourneys"), { recursive: true });
    mkdirSync(join(userData, profile, "Copilot Tips"), { recursive: true });

    if (!isReal) {
      writeSyntheticProfile({
        userData,
        profile
      });
      continue;
    }

    copyFileSync(
      realDatabase,
      journeysFile({
        userData,
        profile
      })
    );
    copyFileSync(
      realTips,
      tipsFile({
        userData,
        profile
      })
    );
  }

  const times = [
    {
      profile: "Default",
      time: new Date("2026-01-01T00:00:00Z")
    },
    {
      profile: "Profile 1",
      time: new Date("2026-06-01T00:00:00Z")
    }
  ];
  for (const { profile, time } of times) {
    utimesSync(
      journeysFile({
        userData,
        profile
      }),
      time,
      time
    );
    utimesSync(
      tipsFile({
        userData,
        profile
      }),
      time,
      time
    );
  }

  writeFileSync(join(userData, "Local State"), LOCAL_STATE);

  return {
    base,
    isReal
  };
}

function readPart({ stem, suffix }: {
  stem: string;
  suffix: string;
}) {
  const file = `${stem}.${suffix}`;

  return existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
}

/**
 * The C# exe is a WinExe: without a console its text goes to a message box, so it runs under a
 * hidden PowerShell whose Start-Process redirects its streams
 */
function runThroughConsole({ command, base, args }: {
  command: string;
  base: string;
  args: string[];
}) {
  const stem = join(base, "..", `out-${Date.now()}`);
  const quotedArgs = args.map(arg => `'${arg}'`).join(",");
  const script = `$p = Start-Process -FilePath '${command}' -ArgumentList ${quotedArgs} -Wait -PassThru `
    + `-NoNewWindow -RedirectStandardOutput '${stem}.out' -RedirectStandardError '${stem}.err'; `
    + `Set-Content -Path '${stem}.code' -Value $p.ExitCode`;

  return new Promise<Result>(done => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      cwd: ROOT,
      env: {
        ...process.env,
        LOCALAPPDATA: base
      },
      windowsHide: true,
      stdio: "ignore"
    });
    let note = "";
    const timer = setTimeout(() => {
      note = "TIMEOUT";
      spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)]);
    }, TIMEOUT_MS);
    child.on("close", () => {
      clearTimeout(timer);
      const code = Number.parseInt(
        readPart({
          stem,
          suffix: "code"
        }).toString().trim(),
        DECIMAL
      );
      done({
        stdout: readPart({
          stem,
          suffix: "out"
        }),
        stderr: readPart({
          stem,
          suffix: "err"
        }).toString("utf8"),
        code: Number.isNaN(code) ? null : code,
        note
      });
      for (const suffix of ["out", "err", "code"]) {
        rmSync(`${stem}.${suffix}`, {
          force: true,
          maxRetries: REMOVE_RETRIES
        });
      }
    });
  });
}

function hasWholeFrame(received: Buffer) {
  const hasHeader = received.length >= LENGTH_PREFIX_BYTES;

  return hasHeader && received.length >= LENGTH_PREFIX_BYTES + received.readUInt32LE(0);
}

function runWithPipes({ name, base, item }: {
  name: Name;
  base: string;
  item: Case;
}) {
  const { command, prefix } = IMPLEMENTATIONS[name];

  return new Promise<Result>(done => {
    const child = spawn(command, [...prefix, ...item.args], {
      cwd: ROOT,
      env: {
        ...process.env,
        LOCALAPPDATA: base
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const chunks: Buffer[] = [];
    let stderr = "";
    let note = "";
    let isClosed = false;
    const timer = setTimeout(() => {
      note = "TIMEOUT";
      child.kill();
    }, TIMEOUT_MS);
    child.stderr.on("data", chunk => {
      stderr += String(chunk);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      const isFirstFrame = item.isWatch && !isClosed && hasWholeFrame(Buffer.concat(chunks));
      if (isFirstFrame) {
        isClosed = true;
        child.stdin.end();
      }
    });
    child.stdin.on("error", () => {});
    child.on("close", code => {
      clearTimeout(timer);
      done({
        stdout: Buffer.concat(chunks),
        stderr,
        code,
        note
      });
    });

    const hasInput = item.input !== undefined;
    if (hasInput) {
      child.stdin.write(item.input);
    }

    if (!item.isWatch) {
      child.stdin.end();
    }
  });
}

function run({ name, base, item }: {
  name: Name;
  base: string;
  item: Case;
}) {
  const isConsoleRun = name === "csharp" && item.input === undefined && item.args[0] !== ORIGIN;
  if (isConsoleRun) {
    return runThroughConsole({
      command: CSHARP_EXECUTABLE,
      base,
      args: item.args
    });
  }

  return runWithPipes({
    name,
    base,
    item
  });
}

function lengthOnly(length: number) {
  const header = Buffer.alloc(LENGTH_PREFIX_BYTES);
  header.writeUInt32LE(length);

  return header;
}

function framed(body: string) {
  const bytes = Buffer.from(body, "utf8");

  return Buffer.concat([lengthOnly(bytes.length), bytes]);
}

function cliCase({ id, command }: {
  id: string;
  command: string;
}) {
  return {
    id,
    args: [command],
    input: undefined,
    isWatch: false
  } satisfies Case;
}

function hostCase({ id, input, isWatch = false }: {
  id: string;
  input: Buffer | undefined;
  isWatch?: boolean;
}) {
  return {
    id: `host ${id}`,
    args: [ORIGIN],
    input,
    isWatch
  } satisfies Case;
}

const CASES: Case[] = [
  cliCase({
    id: "status",
    command: "status"
  }),
  cliCase({
    id: "read",
    command: "read"
  }),
  cliCase({
    id: "read-tips",
    command: "read-tips"
  }),
  cliCase({
    id: "unknown-command",
    command: "frobnicate"
  }),
  hostCase({
    id: "version",
    input: framed("{\"kind\":\"version\"}")
  }),
  hostCase({
    id: "journeys",
    input: framed("{\"kind\":\"journeys\"}")
  }),
  hostCase({
    id: "tips",
    input: framed("{\"kind\":\"tips\"}")
  }),
  hostCase({
    id: "journeys Profile 1",
    input: framed("{\"kind\":\"journeys\",\"profile\":\"Profile 1\"}")
  }),
  hostCase({
    id: "tips Profile 1",
    input: framed("{\"kind\":\"tips\",\"profile\":\"Profile 1\"}")
  }),
  hostCase({
    id: "missing profile",
    input: framed("{\"kind\":\"journeys\",\"profile\":\"Nope\"}")
  }),
  hostCase({
    id: "unknown kind",
    input: framed("{\"kind\":\"dance\"}")
  }),
  hostCase({
    id: "empty body",
    input: framed("")
  }),
  hostCase({
    id: "malformed body",
    input: framed("{nope")
  }),
  hostCase({
    id: "non-string kind",
    input: framed("{\"kind\":5}")
  }),
  hostCase({
    id: "non-object body",
    input: framed("[1,2]")
  }),
  hostCase({
    id: "over-limit length",
    input: lengthOnly(MAXIMUM_INT32)
  }),
  hostCase({
    id: "negative length",
    input: lengthOnly(MAXIMUM_UINT32)
  }),
  hostCase({
    id: "truncated frame",
    input: Buffer.concat([lengthOnly(TRUNCATED_LENGTH), Buffer.from("{\"kind\":\"ver")])
  }),
  hostCase({
    id: "truncated header",
    input: Buffer.from([1, 0])
  }),
  hostCase({
    id: "EOF",
    input: undefined
  }),
  hostCase({
    id: "watch handshake",
    input: framed("{\"kind\":\"watch\"}"),
    isWatch: true
  })
];

function logLines(base: string) {
  const file = join(base, "Cyber Journeys", "companion.log");
  const isMissing = !existsSync(file);
  if (isMissing) {
    return [];
  }

  return readFileSync(file, "utf8").split(/\r?\n/).filter(line => line.length > 0);
}

function show(buffer: Buffer) {
  return JSON.stringify(buffer.toString("utf8")).slice(0, SHOWN_CHARACTERS);
}

function shown(text: string) {
  return JSON.stringify(text.slice(0, SHOWN_ERROR_CHARACTERS));
}

function stripTimestamps(lines: string[]) {
  return JSON.stringify(lines.map(line => line.replace(TIMESTAMP, "<ts> ")));
}

function withoutSandbox({ text, bases }: {
  text: string;
  bases: string[];
}) {
  let result = text.replaceAll("\r\n", "\n");
  for (const base of bases) {
    result = result.split(base).join("<sandbox>");
  }

  return result;
}

function compare({ item, csharp, node, bases }: {
  item: Case;
  csharp: Result & { logs: string[] };
  node: Result & { logs: string[] };
  bases: string[];
}) {
  const diffs: string[] = [];
  const isHost = item.id.startsWith("host");
  const isSame = isHost
    ? csharp.stdout.equals(node.stdout)
    : withoutSandbox({
      text: csharp.stdout.toString("utf8"),
      bases
    }) === withoutSandbox({
      text: node.stdout.toString("utf8"),
      bases
    });
  if (!isSame) {
    diffs.push(`stdout\n  csharp: ${show(csharp.stdout)}\n  node  : ${show(node.stdout)}`);
  }

  const isCodeDifferent = csharp.code !== node.code;
  if (isCodeDifferent) {
    diffs.push(`exit csharp=${csharp.code} node=${node.code}`);
  }

  const isStderrDifferent = csharp.stderr.replaceAll("\r\n", "\n") !== node.stderr;
  if (isStderrDifferent) {
    diffs.push(`stderr\n  csharp: ${shown(csharp.stderr)}\n  node  : ${shown(node.stderr)}`);
  }

  const isNoteDifferent = csharp.note !== node.note;
  if (isNoteDifferent) {
    diffs.push(`note csharp=${csharp.note} node=${node.note}`);
  }

  const isLogDifferent = stripTimestamps(csharp.logs) !== stripTimestamps(node.logs);
  if (isLogDifferent) {
    diffs.push(`log\n  csharp: ${JSON.stringify(csharp.logs)}\n  node  : ${JSON.stringify(node.logs)}`);
  }

  return diffs;
}

async function runInSandbox({ name, sandbox, item }: {
  name: Name;
  sandbox: Sandbox;
  item: Case;
}) {
  const before = logLines(sandbox.base).length;
  const result = await run({
    name,
    base: sandbox.base,
    item
  });

  return {
    ...result,
    logs: logLines(sandbox.base).slice(before)
  };
}

async function main() {
  const csharpSandbox = buildSandbox();
  const nodeSandbox = buildSandbox();
  const bases = [csharpSandbox.base, nodeSandbox.base];
  const rows: Array<{
    id: string;
    isPass: boolean;
    detail: string;
  }> = [];
  for (const item of CASES) {
    const csharp = await runInSandbox({
      name: "csharp",
      sandbox: csharpSandbox,
      item
    });
    const node = await runInSandbox({
      name: "node",
      sandbox: nodeSandbox,
      item
    });
    const diffs = compare({
      item,
      csharp,
      node,
      bases
    });
    rows.push({
      id: item.id,
      isPass: diffs.length === 0,
      detail: diffs.join("\n")
    });
  }

  console.log(`sandbox data: ${csharpSandbox.isReal ? "copies of the real files" : "synthetic"}`);
  for (const row of rows) {
    console.log(`${(row.isPass ? "PASS" : "DIFF").padEnd(VERDICT_WIDTH)}${row.id}`);
  }

  const failed = rows.filter(row => !row.isPass);
  for (const row of failed) {
    console.log(`\n--- ${row.id}\n${row.detail}`);
  }

  console.log(`\n${rows.length - failed.length}/${rows.length} PASS`);
  for (const base of bases) {
    rmSync(base, {
      recursive: true,
      force: true
    });
  }
}

await main();
