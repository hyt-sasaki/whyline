// REQ-38cs：whyline の CLI と、APM で入れたスキルとフックのバージョンが違えば、whyline check が違反にする。
// 防ぐ失敗：片方だけを上げると、スキルが CLI にないコマンドを案内したり、古いフックが編集を止め損ねたりする。
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, REQ, assertClean, check, cliCopy, ledger, makeRepo, violations } from "./run.ts";

const CLI = "1.4.0";
const OLDER = "1.3.2";
const NEWER = "1.5.0";

const kit = kitOfVersion(CLI);

test("スキルとフックが CLI より古ければ違反になり、両方のバージョンと、直すファイルを示す", () => {
  const [{ message, fix }, ...rest] = drift(older());

  assert.deepEqual(rest, [], "違反は 1 件");
  for (const version of [CLI, OLDER]) assert.ok(message.includes(version), message);
  for (const file of ["mise.toml", "apm.yml"]) assert.ok(fix.includes(file), fix);
});

test("スキルとフックが CLI より新しくても違反になり、同じバージョンなら違反にしない", () => {
  assert.equal(drift(checkWith(lockfile(OTHER, whyline(NEWER)))).length, 1, "新しい");

  assertClean(checkWith(lockfile(OTHER, whyline(CLI))), "同じバージョン");
});

test("apm.lock.yaml がないか、whyline の記録がなければ違反にしない", () => {
  assert.equal(drift(older()).length, 1, "whyline の記録がある");

  assertClean(checkWith(undefined), "apm.lock.yaml がない");
  assertClean(checkWith(lockfile(OTHER)), "ほかのパッケージの記録だけがある");
});

test("apm.lock.yaml を読めなければ、評価できないを返し、ファイルの名前を示す", () => {
  const run = checkWith("dependencies: [\n"); // 閉じていない

  assert.equal(run.status, 2, [run.stderr, ...run.lines].join("\n"));
  assert.ok(run.stderr.includes("apm.lock.yaml"), run.stderr);
});

// ---- 準備と読み取り ----

/** package.json のバージョンだけを変えた、whyline の複製。 */
function kitOfVersion(version: string): string {
  const copy = cliCopy();
  cpSync(join(KIT, "rules"), join(copy, "rules"), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as object;
  writeFileSync(join(copy, "package.json"), JSON.stringify({ ...manifest, version }));
  return copy;
}

// APM 0.39 が書く記録のうち、パッケージを見分ける項目とバージョン。
const whyline = (version: string) => `- repo_url: hyt-sasaki/whyline
  name: whyline
  host: github.com
  resolved_ref: v${version}
  version: ${version}
  virtual_path: apm
`;

const OTHER = `- repo_url: example/skills
  name: skills
  host: github.com
  resolved_ref: v9.0.0
  version: 9.0.0
`;

const lockfile = (...dependencies: string[]) => `lockfile_version: '4'\ndependencies:\n${dependencies.join("")}`;

/** lock を apm.lock.yaml に書いたリポジトリで、whyline check を動かす。 */
function checkWith(lock: string | undefined) {
  return check(makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    ...(lock === undefined ? {} : { "apm.lock.yaml": lock }),
  }), {}, kit);
}

/** 古いスキルとフックが入ったリポジトリの結果。2 つの test で使い回す。 */
let cached: ReturnType<typeof checkWith> | undefined;
function older() {
  return cached ??= checkWith(lockfile(OTHER, whyline(OLDER)));
}

/** REQ-38cs の違反。1 件もなければ落とす。 */
function drift(run: ReturnType<typeof checkWith>) {
  const found = violations(run).filter(({ rule }) => rule === "REQ-38cs");
  assert.notEqual(found.length, 0, ["REQ-38cs の違反がない", run.stderr, ...run.lines].join("\n"));
  return found;
}
