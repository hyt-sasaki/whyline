// SPEC-x3st: which ways to run a command whyline guard sees through.
// The policy returns the commands it was given, so one call of whyline guard reads the lines of every scene.
import assert from "node:assert/strict";
import { dirname } from "node:path";
import { after, before, test } from "node:test";
import { chosen, guard, product, reason } from "./shell.ts";

type Command = { argv: string[]; cwd: string; outside: string[] };

/** A line as typed: the command that the project's rules should see. */
const PREFIXED = {
  "nohup git clean -fd a": "git clean -fd a",
  "command git clean -fd b": "git clean -fd b",
  "command -p git clean -fd c": "git clean -fd c",
  "exec git clean -fd d": "git clean -fd d",
  "exec -a name git clean -fd e": "git clean -fd e",
  "nice git clean -fd f": "git clean -fd f",
  "nice -n 5 git clean -fd g": "git clean -fd g",
  "nice -5 git clean -fd h": "git clean -fd h",
  "nice --adjustment=5 git clean -fd i": "git clean -fd i",
  "mise x -- git clean -fd j": "git clean -fd j",
  "mise x node@24 -- git clean -fd k": "git clean -fd k",
  "mise -C . exec -- git clean -fd l": "git clean -fd l",
  "sudo nohup nice git clean -fd m": "git clean -fd m",
  // These only look a command up.
  "command -v git clean": "command -v git clean",
  "command -V git clean": "command -V git clean",
};
const AS_TEXT = {
  "eval 'git clean -fd a'": "git clean -fd a",
  "eval git clean -fd b": "git clean -fd b",
  "eval 'git clean' '-fd c'": "git clean -fd c",
  "mise exec -c 'git clean -fd d'": "git clean -fd d",
  "mise x --command 'git clean -fd e'": "git clean -fd e",
  "mise exec node@24 -c 'nohup git clean -fd f'": "git clean -fd f",
  // This -c belongs to git.
  "mise exec -- git log -c 'git clean'": "git log -c git clean",
};
const HOME_OUTSIDE = ["$HOME", '"$HOME/a"', "${HOME}/b", '"${HOME}"/c'];
const HOME_NOT = ["'$HOME/d'", "$HOMEPAGE/e", "$OTHER/f", "inside"];
const MOVED = ["mise -C .. exec -- rm -rf a", "mise x -C .. -- rm -rf b", "mise --cd=.. exec -c 'rm -rf c'", "mise x -c 'rm -rf d' -C ..", "rm -rf e"];

const scenes = {
  prefixed: Object.keys(PREFIXED),
  text: Object.keys(AS_TEXT),
  home: [...HOME_OUTSIDE, ...HOME_NOT].map((path) => `rm -rf ${path}`),
  moved: MOVED,
};
const seen: Record<string, Command[]> = {};
let dir = "";

before(async () => {
  dir = product({ after }, { "echo.rego": "package policy\n\ndeny contains json.marshal(input)\n" });
  // "true <scene>" marks where the lines of a scene start.
  const text = Object.entries(scenes).flatMap(([scene, lines]) => [`true ${scene}`, ...lines]).join("\n");
  const { commands, problems } = JSON.parse(reason(await guard(dir, text), text) ?? assert.fail("not evaluated")) as { commands: Command[]; problems: string[] };
  assert.deepEqual(problems, []);
  let scene = "";
  for (const command of commands) {
    if (command.argv[0] === "true") {
      scene = command.argv[1];
      seen[scene] = [];
    } else seen[scene].push(command);
  }
});

const commandLines = (commands: Command[]) => commands.map(({ argv }) => argv.join(" "));

test("前に付くコマンドを外して、実行されるコマンドをルールに渡す", () => {
  assert.deepEqual(commandLines(seen.prefixed), Object.values(PREFIXED));
});

test("文字列で受け取ったコマンドを読み解いて、ルールに渡す", () => {
  assert.deepEqual(commandLines(seen.text), Object.values(AS_TEXT));
});

test("先頭の $HOME はホームフォルダーとして、作業フォルダーの外に数える", () => {
  const isOutside = seen.home.map(({ outside }, i) => `${scenes.home[i]}: ${outside.length > 0}`);
  assert.deepEqual(isOutside, [
    ...HOME_OUTSIDE.map((path) => `rm -rf ${path}: true`),
    ...HOME_NOT.map((path) => `rm -rf ${path}: false`),
  ]);
});

test("mise の -C で移った先を、コマンドが動く場所にする", () => {
  const places = seen.moved.map(({ argv, cwd, outside }) => ({ argv: argv.join(" "), cwd, outside }));
  assert.deepEqual(places, [
    { argv: "rm -rf a", cwd: dirname(dir), outside: ["a"] },
    { argv: "rm -rf b", cwd: dirname(dir), outside: ["b"] },
    { argv: "rm -rf c", cwd: dirname(dir), outside: ["c"] },
    { argv: "rm -rf d", cwd: dirname(dir), outside: ["d"] },
    { argv: "rm -rf e", cwd: dir, outside: [] },
  ]);
});

test("新しく読み解く書き方でも、推奨のルールが止める", async (t) => {
  const project = product(t, { "shell.rego": chosen("git_force_push", "rm_rf_outside") });
  const commands = 'mise x -- git push --force\nrm -rf "$HOME/project"';
  const said = reason(await guard(project, commands), commands) ?? "";
  assert.match(said, /強制 push/);
  assert.match(said, /作業フォルダーの外/);
});
