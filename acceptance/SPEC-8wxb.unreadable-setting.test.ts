// SPEC-8wxb: when whyline cannot read a setting, it says which file, and in which of the two versions it compares.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { commit } from "../test-support/commit.ts";
import { whyline } from "./route.ts";
import { GOAL, REQ, GROUP, ledger, makeRepo } from "../test-support/run.ts";

const BROKEN = "{ broken\n";
const SETTINGS = {
  "mise.toml": "\n",
  "package.json": "{}\n",
  ".claude/settings.json": "{}\n",
  ".codex/hooks.json": "{}\n",
  ".codex/config.toml": "\n",
};
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "ledger/paths.cue": ledger(...["ledger/", ".claude/", ".codex/", "docs/", "mise.toml", "package.json"].map((path) => `paths: "${path}": "free"`)),
  "docs/note.md": "\n",
  ...SETTINGS,
};

async function stderrOf(command: string, base: Record<string, string>, head: Record<string, string>) {
  const dir = makeRepo({ ...BASE, ...base });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  try {
    const fork = git("rev-parse", "HEAD");
    commit(dir, { "docs/note.md": "changed\n", ...head });
    const run = await whyline(dir, command);
    return { ...run, fork };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("読めない設定のファイルを、git show に渡せる「版:パス」の形で標準エラーに出す", async () => {
  const readable = await Promise.all(["check", "route"].map((command) => stderrOf(command, {}, {})));
  for (const run of readable) assert.equal(run.status, 0, run.stderr); // 対：どの設定も読めれば止まらない

  // 設定 5 つと 2 つの版の 10 通りを、2 つのコマンドに交互に割り当てる。どちらのコマンドも、どの設定と、どちらの版も 1 回は通る。
  // 設定を読んで場所を書く処理は 2 つのコマンドに共通なので、20 通りは動かさない。
  await Promise.all(Object.entries(SETTINGS).flatMap(([path, valid], i) => [true, false].map(async (atBase) => {
    const command = (i % 2 === 0) === atBase ? "check" : "route";
    const run = await stderrOf(command, atBase ? { [path]: BROKEN } : {}, { [path]: atBase ? valid : BROKEN });
    const label = `whyline ${command}, ${path} broken at ${atBase ? "the base" : "HEAD"}\n${run.stderr}`;
    assert.equal(run.status, 2, label);
    assert.deepEqual(run.lines, [], label);
    // Every "version:path" of a setting in the message. The other files and the other version are readable.
    const named = Object.keys(SETTINGS).flatMap((name) => [`${run.fork}:${name}`, `HEAD:${name}`])
      .filter((name) => run.stderr.includes(name));
    assert.deepEqual(named, [`${atBase ? run.fork : "HEAD"}:${path}`], label);
  })));
});
