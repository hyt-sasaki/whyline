// REQ-tv22: every `whyline <verb>` and `mise run <task>` that a skill tells the reader to run exists.
// The kit's own skills arrive later, so this test gives the check a skill of its own.
// One test: while the REQ is pending, every test in this file must fail.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { KIT, makeRepo, which } from "../test-support/run.ts";

const MISE = `[tasks.check]\nrun = "true"\n\n[tasks."check:ci"]\nrun = "true"\n`;
const FENCE = "```";

/** A repository with one skill. The check reads SKILL.md and the other Markdown files of the skill. */
function repo(skill: string, extra = "") {
  return makeRepo({
    "mise.toml": MISE,
    "skills/sample/SKILL.md": `---\nname: sample\ndescription: d\n---\n\n${skill}\n`,
    "skills/sample/references/more.md": `# more\n\n${extra}\n`,
  });
}

function run(dir: string) {
  const trusted = [dir, process.env.MISE_TRUSTED_CONFIG_PATHS].filter(Boolean).join(delimiter);
  const r = spawnSync(process.execPath, [join(KIT, "dev/tasks/agents/skill-commands.ts"), "skills"], {
    cwd: dir, encoding: "utf8", timeout: 60_000, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: trusted },
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

test("スキルに存在しない whyline のコマンドや mise のタスクを書くと、場所を示して検査が落ちる", () => {
  assert.ok(which("mise"), "mise is not on PATH");

  // The verbs come from the CLI's own usage line, so a verb added to the CLI later is known to the check too.
  const usage = spawnSync(process.execPath, [join(KIT, "src", "main.ts")], { encoding: "utf8" }).stderr;
  const verbs = [...new Set([...usage.matchAll(/whyline ([a-z]+)/g)].map((m) => m[1]))];
  assert.ok(verbs.includes("check") && verbs.includes("query"), `the usage line should list the verbs:\n${usage}`);

  // Every command here exists: each verb of the CLI, with and without arguments, and two tasks.
  const good = run(repo(
    [
      ...verbs.map((verb) => `Run \`whyline ${verb}\`.`),
      "Run `whyline check --base origin/main`, then `mise run check`.",
      "",
      FENCE + "sh",
      "whyline init",
      "whyline query roadmap",
      "whyline test",
      "mise run check:ci",
      FENCE,
      "",
      "The name whyline alone, and a sentence such as mise run nothing outside code, are prose.",
    ].join("\n"),
    "See `whyline query impact REQ-0001`.",
  ));
  assert.equal(good.status, 0, good.out);

  // One unknown name at a time: the check fails, and names the command and where it is.
  const cases: [string, string, string, string][] = [
    ["Run `whyline frobnicate` first.", "", "whyline frobnicate", "skills/sample/SKILL.md:6"],
    [`${FENCE}sh\nwhyline check\nmise run nope\n${FENCE}`, "", "mise run nope", "skills/sample/SKILL.md:8"],
    ["Run `whyline check`.", "Then `mise run check:missing`.", "mise run check:missing", "skills/sample/references/more.md:3"],
    // A known verb earlier on the line does not excuse an unknown one after it.
    ["Run `whyline check && whyline nope x`.", "", "whyline nope", "skills/sample/SKILL.md:6"],
    // A task name is compared whole: `check` exists, `checks` does not.
    ["Run `mise run checks`.", "", "mise run checks", "skills/sample/SKILL.md:6"],
  ];
  for (const [skill, extra, command, where] of cases) {
    const bad = run(repo(skill, extra));
    assert.equal(bad.status, 1, `${command}: ${bad.out}`);
    assert.ok(bad.out.includes(command), `the output should name ${command}:\n${bad.out}`);
    assert.ok(bad.out.includes(where), `the output should say ${where}:\n${bad.out}`);
  }
});
