// SPEC-n6vc: `whyline init --ci` chooses the CI service whose settings are placed.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import { whyline } from "./route.ts";
import { makeRepo } from "./run.ts";
import { WORKFLOW } from "./workflow.ts";

const empty = () => makeRepo({ "README.md": "# product\n" });
const files = (dir: string) => Object.fromEntries((readdirSync(dir, { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile() && !e.parentPath.includes(".git/") && !e.parentPath.endsWith(".git"))
  .map((e) => [join(e.parentPath, e.name).slice(dir.length + 1), readFileSync(join(e.parentPath, e.name), "utf8")]));

test("--ci で CI の設定を選べ、省くと github、none なら置かず、使えない値なら何も置かない", async () => {
  const [plain, github, none, wrong] = [empty(), empty(), empty(), empty()];
  assert.equal((await whyline(plain, "init")).status, 0);
  assert.equal((await whyline(github, "init", "--ci", "github")).status, 0);
  assert.ok(existsSync(join(plain, WORKFLOW)));
  assert.deepEqual(files(plain), files(github));

  assert.equal((await whyline(none, "init", "--ci", "none")).status, 0);
  const { [WORKFLOW]: _, ...rest } = files(github);
  assert.deepEqual(files(none), rest);

  const before = files(wrong);
  const refused = await whyline(wrong, "init", "--ci", "gitlab");
  assert.equal(refused.status, CANNOT_EVALUATE);
  for (const word of ["gitlab", "github", "none"]) assert.ok(refused.stderr.includes(word), refused.stderr);
  assert.deepEqual(files(wrong), before);

  writeFileSync(join(plain, WORKFLOW), "edited\n");
  assert.equal((await whyline(plain, "init", "--ci", "none")).status, 0);
  assert.equal(readFileSync(join(plain, WORKFLOW), "utf8"), "edited\n");
});
