import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { Answer, indentJson } from "#src/core/payload.ts";
import {
  isTrueMember,
  objectMember,
  rawArrayMember,
  rawTextMember,
  readRootObject,
  textMember
} from "#src/core/raw-json.ts";

const VERSION_OPTIONS = {
  version: "1.2.3",
  isStoreBuild: false
};

describe("and NM-8 envelope member order", () => {
  for (const { name, answer, json } of [
    {
      name: "success is version, ok",
      answer: Answer.success(),
      json: '{"version":"1.2.3","ok":true}'
    },
    {
      name: "a refusal is version, ok, error",
      answer: Answer.refusal("boom"),
      json: '{"version":"1.2.3","ok":false,"error":"boom"}'
    },
    {
      name: "nothing to read carries hasEdgeData between ok and error",
      answer: Answer.nothingToRead("none"),
      json: '{"version":"1.2.3","ok":false,"hasEdgeData":false,"error":"none"}'
    },
    {
      name: "not running carries isRunning between ok and error",
      answer: Answer.notRunning(),
      json: '{"version":"1.2.3","ok":false,"isRunning":false,"error":"the companion app is not running"}'
    }
  ]) {
    test(name, () => {
      assert.equal(answer.toJson(VERSION_OPTIONS), json);
    });
  }

  test("isLicensed comes last, and only in a Store build", () => {
    const answer = Answer.success().addText({
      name: "profile",
      value: "Default"
    });

    assert.equal(
      answer.toJson({
        version: "1",
        isStoreBuild: true
      }),
      '{"version":"1","ok":true,"profile":"Default","isLicensed":true}'
    );
    assert.equal(
      answer.toJson({
        version: "1",
        isStoreBuild: false
      }),
      '{"version":"1","ok":true,"profile":"Default"}'
    );
  });

  test("a null text member is the literal null; raw members are passed through verbatim", () => {
    const json = Answer.success()
      .addText({
        name: "snapshotTime",
        value: null
      })
      .addRaw({
        name: "journeys",
        rawJson: "[ 1.0 , 12345678901234567890 ]"
      })
      .toJson(VERSION_OPTIONS);

    assert.equal(json, '{"version":"1.2.3","ok":true,"snapshotTime":null,"journeys":[ 1.0 , 12345678901234567890 ]}');
  });

  test("only the not-running answer reads as an app that is stopped", () => {
    assert.equal(Answer.notRunning().isAppStopped, true);
    assert.equal(Answer.refusal("x").isAppStopped, false);
    assert.equal(Answer.success().isAppStopped, false);
  });

  test("text is quoted and escaped", () => {
    const json = Answer.refusal('a"b\\c\nd\u0001').toJson(VERSION_OPTIONS);

    assert.equal(JSON.parse(json).error, 'a"b\\c\nd\u0001');
  });
});

describe("JS raw member scanning", () => {
  for (const { name, json, member = "journeys", raw } of [
    {
      name: "an array member is the exact source text",
      json: '{ "journeys" :  [ {"id":12345678901234567890} , 1e2 ]  , "x":1}',
      raw: '[ {"id":12345678901234567890} , 1e2 ]'
    },
    {
      name: "a non-array member reads as []",
      json: '{"journeys":{"a":1}}',
      raw: "[]"
    },
    {
      name: "an absent member reads as []",
      json: '{"journeys":{"a":1}}',
      member: "tips",
      raw: "[]"
    },
    {
      name: "the last of a duplicated member wins",
      json: '{"a":[1],"a":[2]}',
      member: "a",
      raw: "[2]"
    }
  ]) {
    test(name, () => {
      assert.equal(
        rawArrayMember({
          members: readRootObject(json),
          name: member
        }),
        raw
      );
    });
  }

  test("a non-string language reads as null and a string is raw", () => {
    for (const [language, raw] of [
      ["3", "null"],
      ['"en\\u002DUS"', '"en\\u002DUS"']
    ]) {
      assert.equal(
        rawTextMember({
          members: readRootObject(`{"language":${language}}`),
          name: "language"
        }),
        raw
      );
    }
  });

  test("a non-object root has no members", () => {
    assert.equal(readRootObject("[1,2]").size, 0);
    assert.equal(readRootObject("42").size, 0);
  });

  test("malformed JSON throws with the offset", () => {
    assert.throws(() => readRootObject('{"a":[1,'), /malformed JSON at offset/);
    assert.throws(() => readRootObject('{"a":1} trailing'), /malformed JSON at offset/);
    assert.throws(() => readRootObject(""), /malformed JSON at offset 0/);
  });

  test("nesting deeper than 64 levels throws", () => {
    assert.throws(() => readRootObject(`{"a":${"[".repeat(65)}${"]".repeat(65)}}`), /deeper than 64/);
    assert.doesNotThrow(() => readRootObject(`{"a":${"[".repeat(63)}${"]".repeat(63)}}`));
  });

  test("a truncated unicode escape in a string is an error, not a crash", () => {
    const members = readRootObject('{"kind":"tips\\u12"}');

    assert.throws(() =>
      textMember({
        members,
        name: "kind"
      })
    );
  });

  test("textMember unescapes; objectMember and isTrueMember read their kinds", () => {
    const members = readRootObject('{"t":"a\\nb","o":{"x":true},"f":"true"}');

    for (const { name, text } of [
      {
        name: "t",
        text: "a\nb"
      },
      { name: "o" }
    ]) {
      assert.equal(
        textMember({
          members,
          name
        }),
        text
      );
    }

    assert.equal(
      isTrueMember({
        members: objectMember({
          members,
          name: "o"
        }),
        name: "x"
      }),
      true
    );
    assert.equal(
      isTrueMember({
        members,
        name: "f"
      }),
      false
    );
  });
});

describe("indentJson", () => {
  test("indents two spaces and keeps empty containers on one line", () => {
    assert.equal(indentJson('{"a":[1,2],"b":{},"c":[]}'), '{\n  "a": [\n    1,\n    2\n  ],\n  "b": {},\n  "c": []\n}');
  });

  test("leaves string contents alone", () => {
    assert.equal(indentJson('{"a":"x, y: {z}"}'), '{\n  "a": "x, y: {z}"\n}');
  });
});
