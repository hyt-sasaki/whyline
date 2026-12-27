// REQ-zdez: when cue cannot run, cue vet fails without pointing at the ledger, the export fails,
// the git base cannot be read, CLI input is invalid, ledger/ is missing,
// a rule omits a required field, or the check process is stopped by a signal,
// whyline returns "cannot evaluate" (REQ-fk92's exit code 2) and never passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { GOAL, KIT, REQ, SPEC, check, ledger, makeRepo, pathWithBrokenExport, pathWithCrashingVet, pathWithoutCue, which } from "./run.ts";

const clean = { "ledger/ledger.cue": ledger(GOAL, REQ, SPEC) };

test("cue を実行できない", () => {
  const run = check(makeRepo(clean), { PATH: pathWithoutCue() });
  assert.equal(run.status, 2, run.stderr);
});

test("cue vet が定義ファイルの誤りを示さずに失敗した", () => {
  const run = check(makeRepo(clean), { PATH: pathWithCrashingVet() });
  assert.equal(run.status, 2, run.stderr);
  assert.ok(!run.lines.some((l) => l.includes('"verdict"')), "no violation lines");
});

test("書き出しに失敗した", () => {
  const run = check(makeRepo(clean), { PATH: pathWithBrokenExport() });
  assert.equal(run.status, 2, run.stderr);
});

test("git の基準が取れない", () => {
  const run = check(makeRepo(clean, { git: false }));
  assert.equal(run.status, 2, run.stderr);
});

for (const { name, args } of [
  { name: "知らないサブコマンドを渡した", args: ["unknown-command"] },
  { name: "不正な引数を渡した", args: ["check", "--base"] },
]) {
  test(name, () => {
    const cwd = makeRepo(clean);
    const cli = (args: string[]) => spawnSync(process.execPath, [join(KIT, "src/main.ts"), ...args], { cwd, encoding: "utf8", timeout: 60_000 });
    assert.equal(cli(["check", "--base", "HEAD"]).status, 0); // 対：正しい指定なら同じリポジトリで通る
    const run = cli(args);
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stderr);
    assert.doesNotMatch(run.stdout, /"verdict"\s*:\s*"violation"/);
  });
}

test("whyline init with wrong arguments cannot be evaluated and writes nothing", () => {
  for (const args of [["unknown"], [""], ["--help"], ["unknown", "extra"]]) {
    const cwd = makeRepo({ "src/main.ts": "\n" });
    const run = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "init", ...args], { cwd, encoding: "utf8", timeout: 60_000 });
    const label = `init ${JSON.stringify(args)}`;
    assert.equal(run.status, 2, `${label}\n${run.stderr}`);
    assert.notEqual(run.stderr.trim(), "", label);
    const status = spawnSync("git", ["status", "--porcelain", "--ignored"], { cwd, encoding: "utf8" });
    assert.equal(status.stdout, "", label);
  }
});

test("ledger/ がない", () => {
  assert.equal(check(makeRepo({ ...clean, "README.md": "x\n" })).status, 0); // 対：ledger/ があれば通る
  const run = check(makeRepo({ "README.md": "No ledger in this repository.\n" }));
  assert.equal(run.status, 2, run.stderr);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});

for (const missing of ["id", "message", "fix"]) test(`規則が ${missing} を返さない`, (t) => {
  // The CLI reads rules from its own kit, not from the product repository.
  const kit = realpathSync(mkdtempSync(join(tmpdir(), "whyline-kit-")));
  t.after(() => rmSync(kit, { recursive: true, force: true }));
  cpSync(join(KIT, "src"), join(kit, "src"), { recursive: true });
  mkdirSync(join(kit, "ledger"));
  cpSync(join(KIT, "ledger/schema.cue"), join(kit, "ledger/schema.cue"));
  for (const name of ["oxigraph", "unbash"]) cpSync(join(KIT, "node_modules", name), join(kit, "node_modules", name), { recursive: true });
  mkdirSync(join(kit, "rules"));
  const run = (vars: string[]) => {
    const names = vars.map((v) => "?" + v).join(" ");
    writeFileSync(join(kit, "rules/REQ-0001.fields.rq"),
      `SELECT ${names} WHERE { VALUES (${names}) { (${vars.map(() => '"x"').join(" ")}) } }\n`);
    return check(makeRepo(clean), {}, kit);
  };
  const all = ["id", "message", "fix"];
  assert.equal(run(all).status, 1); // 対：3 つとも返せば違反 1 件になる
  const broken = run(all.filter((v) => v !== missing));
  assert.equal(broken.status, 2, broken.stderr);
  assert.ok(!broken.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});

test("検査の処理がシグナルで止まった", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "whyline-bin-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  // The fake cue is only on this run's PATH; its parent is the disposable check subprocess.
  const PATH = [bin, process.env.PATH ?? ""].join(delimiter);
  writeFileSync(join(bin, "cue"), `#!/bin/sh\nexec "${which("cue")}" "$@"\n`, { mode: 0o755 });
  assert.equal(check(makeRepo(clean), { PATH }).status, 0); // 対：止めなければ同じ組み立てで通る
  writeFileSync(join(bin, "cue"), '#!/bin/sh\nkill -KILL "$PPID"\n', { mode: 0o755 });
  const run = check(makeRepo(clean), { PATH: [bin, process.env.PATH ?? ""].join(delimiter) });
  assert.equal(run.status, 2, run.stderr);
  assert.ok(!run.lines.some((line) => /"verdict"\s*:\s*"violation"/.test(line)), "no violation lines");
});
