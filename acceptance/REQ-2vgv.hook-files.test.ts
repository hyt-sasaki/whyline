// REQ-2vgv: a file that an agent hook runs is on the check side of REQ-2cmn, wherever it is placed.
// One test on purpose: while REQ-2vgv is pending, every pending test must fail, and the
// "no violation" cases alone already pass today.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { commit, whyline, type Edits } from "./route.ts";
import { GOAL, REQ, GROUP, assertClean, ledger, makeRepo, violations } from "./run.ts";

const hooks = (...commands: object[]) => ({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: commands.map((c) => ({ type: "command", ...c })) }] } });
const CLAUDE = ".claude/settings.json";
// The first two are the forms in the Claude Code manual, the last one is how whyline's own hooks start.
const claude = JSON.stringify(hooks(
  { command: '"${CLAUDE_PROJECT_DIR}"/docs/shell.sh --strict' },
  { command: "${CLAUDE_PROJECT_DIR}/docs/exec.sh", args: [] },
  { command: "node", args: ["${CLAUDE_PROJECT_DIR}/docs/args.ts"] },
  { command: '(root=$(git rev-parse --show-toplevel) && cd "$root" && . ./docs/env.sh && exec node --permission "$@" docs/cd.ts) || exit 1' },
  { command: "node src/hook.ts" },
));
const BASE = {
  "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
  "ledger/paths.cue": ledger(...Object.entries({ "src/": "impl", "docs/": "free", "ledger/": "free", ".claude/": "check", ".codex/": "free" })
    .map(([path, value]) => `paths: "${path}": "${value}"`)),
  [CLAUDE]: claude,
  // The form in the Codex manual. Codex reads the inline table in config.toml as well.
  ".codex/hooks.json": JSON.stringify(hooks({ command: '/usr/bin/python3 "$(git rev-parse --show-toplevel)/docs/codex.py"' })),
  ".codex/config.toml": '[[hooks.PreToolUse]]\nmatcher = "Bash"\n[[hooks.PreToolUse.hooks]]\ntype = "command"\ncommand = "node docs/inline.ts"\n',
  "src/a.ts": "\n", "src/hook.ts": "\n", "docs/note.md": "\n",
};
const called = ["shell.sh", "exec.sh", "args.ts", "env.sh", "cd.ts", "codex.py", "inline.ts"].map((name) => `docs/${name}`);

async function changed(edits: Edits, command = "check") {
  const dir = makeRepo({ ...BASE, ...Object.fromEntries(called.map((path) => [path, "\n"])) });
  try {
    commit(dir, edits);
    return await whyline(dir, command);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const edit = "# changed\n";

test("whyline check と whyline route は、フックが呼ぶファイルを検査側に数える", async () => {
  await Promise.all(called.map(async (path) => {
    const run = await changed({ [path]: edit, "src/a.ts": edit });
    const hits = violations(run).filter((v) => v.rule === "REQ-2cmn");
    assert.equal(hits.length, 1, `${path}: ${run.stderr}\n${run.lines.join("\n")}`);
    assert.ok(hits[0].message.includes(path) && hits[0].message.includes("src/a.ts"), hits[0].message);
  }));

  // Removing the hook in the same diff does not free its script: the base still runs it. (.codex/ is free here, so only the script counts.)
  const unhooked = await changed({ ".codex/hooks.json": null, "docs/codex.py": edit, "src/a.ts": edit });
  assert.match(violations(unhooked).find((v) => v.rule === "REQ-2cmn")?.message ?? "", /docs\/codex\.py/);

  const { route } = JSON.parse((await changed({ "docs/shell.sh": edit }, "route")).lines[0]);
  assert.equal(route, "read-all");

  // An impl file stays on the implementation side, and a file no hook runs stays free.
  assertClean(await changed({ "src/hook.ts": edit, "src/a.ts": edit }), "impl");
  assertClean(await changed({ "docs/note.md": edit, "src/a.ts": edit }), "free");

  // Settings that cannot be read are "cannot evaluate", not "no hooks".
  const broken = await changed({ [CLAUDE]: "{", "docs/shell.sh": edit });
  assert.equal(broken.status, 2, broken.lines.join("\n"));
});
