// SPEC-fxz3: when whyline stops with "cannot evaluate", stderr says what happened and what to do next.
// When it stops is up to SPEC-zdez.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL, GROUP, REQ, check, cli, ledger, makeRepo, pathWithoutCue, type Run } from "../test-support/run.ts";

const clean = { "ledger/ledger.cue": ledger(GOAL, REQ, GROUP) };

function assertStopped(run: Run, happened: RegExp, next: RegExp) {
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, happened, "起きたこと");
  assert.match(run.stderr, next, "次にすること");
}

test("比べる元のコミットがないと、そのことと、付ける引数を書く", () => {
  assertStopped(check(makeRepo(clean, { git: false })), /比べる元/, /--base/);
});

test("--base のブランチがないと、その名前と、付け直す引数を書く", () => {
  assertStopped(cli(makeRepo(clean), ["check", "--base", "no-such-branch"]), /no-such-branch/, /--base/);
});

test("cue がないと、そのことと、入れるコマンドを書く", () => {
  assertStopped(check(makeRepo(clean), { PATH: pathWithoutCue() }), /cue/, /mise install/);
});

test("ledger/ がないと、そのことと、whyline init の実行を書く", () => {
  const repo = makeRepo({ "README.md": "# product\n" });
  for (const args of [["check"], ["test"], ["query", "roadmap"]]) {
    assertStopped(cli(repo, args), /ledger\//, /whyline init/);
  }
});

test("知らないコマンドには、渡された名前と、使えるコマンドのすべてを書く", () => {
  const run = cli(makeRepo(clean), ["chek"]);
  assertStopped(run, /\bchek\b/, /whyline check/);
  for (const name of ["init", "check", "guard", "route", "query impact", "query roadmap", "test"]) {
    assert.ok(run.stderr.includes(`whyline ${name}`), `${name} がない:\n${run.stderr}`);
  }
});

test("使えない引数には、渡された引数と、使える書き方を書く", () => {
  const repo = makeRepo(clean);
  for (const { args, next } of [
    { args: ["check", "--bse"], next: /--base/ },
    { args: ["route", "--bse"], next: /--base/ },
    { args: ["test", "--bse"], next: /whyline test/ },
    { args: ["query", "--bse"], next: /whyline query impact/ },
    { args: ["init", "--bse"], next: /--ci/ },
  ]) assertStopped(cli(repo, args), /--bse/, next);
});
