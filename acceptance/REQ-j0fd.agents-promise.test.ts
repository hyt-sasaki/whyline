// REQ-j0fd：AGENTS.md に APM で入れた whyline の約束が古ければ、whyline check が違反にする。
// 防ぐ失敗：whyline を更新したあとに apm compile を忘れると、エージェントが古い約束に従い続け、誰も気づけない。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, REQ, apmLock, assertClean, check, ledger, makeRepo, violations } from "../test-support/run.ts";

const PROMISE_FILE = ".apm/instructions/whyline.instructions.md";
const PROMISE = readFileSync(join(KIT, "apm", PROMISE_FILE), "utf8").trim();
const OLD_PROMISE = PROMISE.split("\n").slice(1).join("\n"); // 1 行目がまだなかったころの約束

const MARKS = "<!-- apm:start -->\n<!-- apm:end -->";

const { version } = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as { version: string };
const LOCK = apmLock({ "hyt-sasaki/whyline": version });
const UPDATED = compiled(PROMISE);

test("apm compile を忘れて約束が古いままなら違反になり、コマンドを動かす順に示す。apm compile で新しくすれば違反にしない", () => {
  const [{ message, fix }, ...rest] = outdated(checkWith(UPDATED.replace(PROMISE, OLD_PROMISE)));

  assert.deepEqual(rest, [], "違反は 1 件");
  assert.ok(message.includes("AGENTS.md"), message);
  assert.match(fix, /apm install.*apm compile.*apm install/s);

  assertClean(checkWith(UPDATED), "apm compile のあと");
});

test("約束が目印の外にだけあって、間が空なら違反になる", () => {
  assert.equal(outdated(checkWith([PROMISE, MARKS, PROMISE].join("\n"))).length, 1);
});

// apm.lock.yaml だけがあり、AGENTS.md がない場面は、REQ-38cs のテストが確かめる。
test("目印がないか、whyline を APM で入れていなければ違反にしない", () => {
  assert.equal(outdated(checkWith(MARKS)).length, 1, "目印があり、whyline を APM で入れている");

  assertClean(checkWith("# 自分のメモ\n"), "目印がない");
  assertClean(checkWith(MARKS, apmLock({ "example/skills": "9.0.0" })), "ほかのパッケージだけを入れている");
});

// ---- 準備と読み取り ----

/** 本物の apm compile が、約束と利用者の指示を AGENTS.md の目印の間に入れた結果。 */
function compiled(promise: string): string {
  const dir = makeRepo({
    "apm.yml": "name: sample\nversion: 1.0.0\ntarget: codex\ncompilation:\n  agents_md:\n    mode: managed_section\n",
    [PROMISE_FILE]: `${promise}\n`,
    ".apm/instructions/own.instructions.md": "- 利用者が自分で足した指示。\n",
    "AGENTS.md": `# 自分のメモ\n\n${MARKS}\n\n自分のあとがき\n`,
  }, { git: false });
  const run = spawnSync("apm", ["compile"], { cwd: dir, encoding: "utf8", timeout: 30_000 });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const agents = readFileSync(join(dir, "AGENTS.md"), "utf8");
  for (const text of ["自分のメモ", "利用者が自分で足した指示", "自分のあとがき"]) assert.ok(agents.includes(text), agents);
  return agents;
}

/** agents を AGENTS.md に、lock を apm.lock.yaml に書いたリポジトリで、whyline check を動かす。 */
function checkWith(agents: string, lock = LOCK) {
  return check(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "AGENTS.md": agents,
    "apm.lock.yaml": lock,
  }));
}

/** REQ-j0fd の違反。1 件もなければ落とす。 */
function outdated(run: ReturnType<typeof checkWith>) {
  const found = violations(run).filter(({ rule }) => rule === "REQ-j0fd");
  assert.notEqual(found.length, 0, ["REQ-j0fd の違反がない", run.stderr, ...run.lines].join("\n"));
  return found;
}
