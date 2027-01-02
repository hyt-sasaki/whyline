// SPEC-46rd: on a Node.js older than whyline's own `engines`, every command says which version it needs.
// Raising `engines` in a copy of the kit makes the running Node.js the old one, so no other Node.js is installed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import { hookAnswer } from "../dev/modules/external/agent-hooks.ts";
import { GOAL, GROUP, KIT, REQ, cliCopy, ledger, makeRepo } from "../test-support/run.ts";

const CURRENT = process.versions.node;
const TOO_NEW = "999.8.7";
// "9.0.0" is older than "24.2.0", but comes after it as text.
const OLD_MAJOR = "9.0.0";

const PATHS = ledger(
  `paths: "ledger/": "contract"`, `paths: "rules/": "check"`, `paths: "src/": "impl"`,
  `paths: "docs/": "free"`, `paths: "package.json": "free"`,
);

let kit = "";
let repo = "";

before(() => {
  kit = cliCopy();
  cpSync(join(KIT, "rules"), join(kit, "rules"), { recursive: true });
  repo = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "ledger/paths.cue": PATHS,
    // The project's own engines are not whyline's: they must not stop whyline.
    "package.json": `{ "engines": { "node": ">=${TOO_NEW}" } }\n`,
  });
  // The implementation side has a change, so whyline guard denies an edit under rules/.
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src/a.ts"), "// changed\n");
});

function requireNode(version: string) {
  const manifest = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as object;
  writeFileSync(join(kit, "package.json"), JSON.stringify({ ...manifest, engines: { node: `>=${version}` } }));
}

function whyline(args: string[], input = "") {
  return spawnSync(process.execPath, [join(kit, "src/main.ts"), ...args], { cwd: repo, encoding: "utf8", timeout: 60_000, input });
}

function guard(tool_name: string, tool_input: object) {
  const run = whyline(["guard"], JSON.stringify({ session_id: "s", cwd: repo, hook_event_name: "PreToolUse", tool_name, tool_input }));
  assert.equal(run.status, 0, run.stderr);
  assert.notEqual(run.stdout, "", "the agent should be told");
  return hookAnswer(run.stdout).hookSpecificOutput;
}

const edit = (path: string) => guard("Edit", { file_path: join(repo, path), old_string: "a", new_string: "b" });

function assertBothVersions(message: string) {
  assert.ok(message.includes(TOO_NEW), `the needed version: ${message}`);
  assert.ok(message.includes(CURRENT), `the current version: ${message}`);
}

test("Node.js が下限より古いと whyline check は評価できないを返し、新しければ動く", () => {
  requireNode(TOO_NEW);
  const old = whyline(["check"]);
  assert.equal(old.status, 2, old.stderr);
  assert.equal(old.stdout, "");
  assertBothVersions(old.stderr);

  requireNode(OLD_MAJOR);
  const supported = whyline(["check"]);
  assert.equal(supported.status, 0, `${supported.stderr}${supported.stdout}`);
});

test("Node.js が下限より古いと、ほかのコマンドも評価できないを返し、必要なバージョンを示す", () => {
  requireNode(TOO_NEW);
  for (const args of [["init"], ["query", "roadmap"], ["route"], ["test"]]) {
    const run = whyline(args);
    assert.equal(run.status, 2, `${args.join(" ")}\n${run.stderr}`);
    assertBothVersions(run.stderr);
  }
  const { stdout } = spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: repo, encoding: "utf8" });
  assert.equal(stdout, "?? src/a.ts\n", "whyline init should write nothing");
});

test("Node.js が下限より古いと whyline guard は止めずにエージェントに知らせ、下限と同じなら止める", () => {
  requireNode(TOO_NEW);
  const calls = {
    "逆の側の編集": () => edit("rules/a.rq"),
    "同じ編集をもう一度": () => edit("rules/a.rq"),
    "分類が free の編集": () => edit("docs/a.md"),
    "コマンド": () => guard("Bash", { command: "ls" }),
  };
  for (const [label, call] of Object.entries(calls)) {
    const { hookEventName, additionalContext, ...rest } = call();
    assert.deepEqual({ hookEventName, rest }, { hookEventName: "PreToolUse", rest: {} }, label);
    assertBothVersions(additionalContext ?? "");
  }

  requireNode(CURRENT);
  assert.equal(edit("rules/a.rq").permissionDecision, "deny");
});
