import assert from "node:assert/strict";
import { lstatSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCue } from "../../modules/external/cue.ts";

test("同じタグで配る CLI と APM のバージョンが一致する", () => {
  const cliFile = "package.json";
  const apmFile = "apm/apm.yml";
  const cli = JSON.parse(readFileSync(cliFile, "utf8")) as { version: string };
  const apm = readCue([apmFile]) as { version: string };
  assert.equal(apm.version, cli.version,
    `${cliFile}（${cli.version}）と ${apmFile}（${apm.version}）の version を同じ値にしてください。`);
});

test("package.json のバージョンの Release の説明文がある", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const file = `docs/releases/v${version}.md`;
  const written = lstatSync(file, { throwIfNoEntry: false })?.isFile() && readFileSync(file, "utf8").trim() !== "";
  assert.ok(written, `${file} がないか空です。.apm/skills/release-notes/SKILL.md の手順で説明文を書いてください。`);
});
