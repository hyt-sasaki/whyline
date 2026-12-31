import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exportCue } from "../external/cue.ts";

test("同じタグで配る CLI と APM のバージョンが一致する", () => {
  const cliFile = "package.json";
  const apmFile = "apm/apm.yml";
  const cli = JSON.parse(readFileSync(cliFile, "utf8"));
  const apm = JSON.parse(exportCue([apmFile]));
  assert.equal(apm.version, cli.version,
    `${cliFile}（${cli.version}）と ${apmFile}（${apm.version}）の version を同じ値にしてください。`);
});
