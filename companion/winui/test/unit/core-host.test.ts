import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { runHost } from "#src/core/host.ts";
import { frame } from "#src/core/native-message.ts";

import { createSandbox, createTestPresence, decodeFrames, timeStampFor, waitFor } from "./core-fixtures.ts";

async function setup({ isRunning = true, isStoreBuild = false } = {}) {
  const sandbox = createSandbox();
  const presence = createTestPresence();
  if (isRunning) {
    await presence.hold(() => {});
  }

  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const chunks: Buffer[] = [];
  const events: string[] = [];
  stdout.on("data", chunk => {
    chunks.push(chunk);
    events.push("answer");
  });

  return {
    sandbox,
    presence,
    stdin,
    events,
    /** Sends each request, then runs the host to its exit code */
    run(...requests: string[]) {
      if (requests.length > 0) {
        stdin.write(Buffer.concat(requests.map(frame)));
      }

      return runHost({
        stdin,
        stdout,
        presence,
        location: sandbox.location,
        settleMilliseconds: 40,
        log: message => events.push(`log: ${message}`),
        version: "9.9.9",
        isStoreBuild
      });
    },
    messages: () => decodeFrames(Buffer.concat(chunks))
  };
}

describe("NM host: one request, one answer, exit", () => {
  for (const { name, request, answer, ...options } of [
    {
      name: "answer order 1: an unknown kind is refused whether or not the app runs",
      isRunning: false,
      request: '{"kind":"nope"}',
      answer:
        '{"version":"9.9.9","ok":false,"error":"unknown request \\"nope\\" - expected one of: journeys, tips, version, watch"}'
    },
    {
      name: "answer order 2: version is answered without presence",
      isRunning: false,
      request: '{"kind":"version"}',
      answer: '{"version":"9.9.9","ok":true}'
    },
    {
      name: "answer order 3: not running is the not-running answer, before any read",
      isRunning: false,
      request: '{"kind":"journeys"}',
      answer: '{"version":"9.9.9","ok":false,"isRunning":false,"error":"the companion app is not running"}'
    },
    {
      name: "isLicensed:true is last, and only in a Store build",
      isStoreBuild: true,
      request: '{"kind":"version"}',
      answer: '{"version":"9.9.9","ok":true,"isLicensed":true}'
    },
    {
      name: "a watch with nothing to watch is the nothing-to-read answer, and the host exits",
      request: '{"kind":"watch"}',
      answer:
        '{"version":"9.9.9","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has anything to watch yet"}'
    }
  ]) {
    test(name, async () => {
      const host = await setup(options);

      assert.equal(await host.run(request), 0);
      assert.deepEqual(host.messages(), [answer]);
    });
  }

  test("answer order 5: reads answer journeys and tips for the named profile", async () => {
    const host = await setup();
    const tipsText = '{"language":"fr","tips":[1]}';
    host.sandbox.writeJourneys({
      profile: "Profile 1",
      rows: [[timeStampFor(1_700_000_000_000n), '{"journeys":[{"id":12345678901234567890}]}']]
    });
    host.sandbox.writeTips({
      profile: "Profile 1",
      text: tipsText
    });
    await host.run('{"kind":"journeys","profile":"Profile 1"}');

    assert.deepEqual(host.messages(), [
      '{"version":"9.9.9","ok":true,"profile":"Profile 1","journeys":[{"id":12345678901234567890}],"snapshotTime":"2023-11-14T22:13:20.000Z"}'
    ]);

    const tips = await setup();
    tips.sandbox.writeJourneys();
    tips.sandbox.writeTips({ text: tipsText });
    await tips.run('{"kind":"tips"}');

    assert.deepEqual(tips.messages(), ['{"version":"9.9.9","ok":true,"profile":"Default","language":"fr","tips":[1]}']);
  });

  test("a request naming journeys, nothing, or anything unreadable asks for journeys, and finding none says so", async () => {
    const requests = [
      '{"kind":"journeys"}',
      "{}",
      '{"kind":5}',
      '{"kind":null,"profile":false}',
      "[1,2]",
      "not json",
      '{"kind":"tips\\u12"}',
      ""
    ];
    for (const request of requests) {
      const host = await setup();
      await host.run(request);

      assert.deepEqual(
        host.messages(),
        [
          '{"version":"9.9.9","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has generated any journeys yet"}'
        ],
        request
      );
    }
  });

  test("an empty stdin asks for journeys too", async () => {
    const host = await setup();
    host.stdin.end();
    await host.run();

    assert.match(host.messages()[0] ?? "", /generated any journeys yet/);
  });

  test("a non-string profile is absent: the newest profile is read", async () => {
    const host = await setup();
    host.sandbox.writeJourneys();
    await host.run('{"kind":"journeys","profile":7}');

    assert.match(host.messages()[0] ?? "", /"profile":"Default"/);
  });

  test("a failing read is a refusal with the error's message", async () => {
    const host = await setup();
    host.sandbox.writeTips({ text: "{" });
    await host.run('{"kind":"tips"}');

    assert.match(host.messages()[0] ?? "", /"ok":false,"error":"Edge's Copilot tips cache could not be read - /);
  });

  test("the log line is written before the answer", async () => {
    const host = await setup();
    await host.run('{"kind":"journeys"}');

    assert.deepEqual(host.events, [
      "log: host: journeys - No Edge profile on this machine has generated any journeys yet",
      "answer"
    ]);
  });

  test("an ok answer logs ok, and the log carries the kind", async () => {
    const host = await setup({ isRunning: false });
    await host.run('{"kind":"version"}');

    assert.equal(host.events[0], "log: host: version - ok");
  });

  test("stdout carries exactly one framed answer and a second request is never read", async () => {
    const host = await setup();

    assert.equal(await host.run('{"kind":"version"}', '{"kind":"tips"}'), 0);
    assert.equal(host.messages().length, 1);
  });
});

describe("a watch request", () => {
  test("is answered watching:true and held until the port closes", async () => {
    const host = await setup();
    host.sandbox.writeJourneys();
    let isDone = false;
    const running = host.run('{"kind":"watch"}').finally(() => {
      isDone = true;
    });
    await waitFor(() => host.messages().length === 1);
    await sleep(100);

    assert.deepEqual(host.messages(), ['{"version":"9.9.9","ok":true,"watching":true}']);
    assert.equal(isDone, false);
    host.stdin.end();

    assert.equal(await running, 0);
  });

  test("with the app off is the not-running answer, then sleeps until the app starts and says started", async () => {
    const host = await setup({ isRunning: false });
    const running = host.run('{"kind":"watch"}');
    await waitFor(() => host.messages().length === 1);
    await sleep(300);

    assert.equal(host.messages().length, 1);
    await host.presence.hold(() => {});

    assert.equal(await running, 0);
    assert.deepEqual(host.messages().slice(1), ['{"version":"9.9.9","ok":true,"started":true}']);
    assert.equal(host.events.includes("log: watch: the app started"), true);
  });

  test("with the app off, the port closing ends the wait without a word", async () => {
    const host = await setup({ isRunning: false });
    const running = host.run('{"kind":"watch"}');
    await waitFor(() => host.messages().length === 1);
    host.stdin.end();

    assert.equal(await running, 0);
    assert.equal(host.messages().length, 1);
  });
});
