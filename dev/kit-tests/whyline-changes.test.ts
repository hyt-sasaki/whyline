import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { nodePermissions } from "../../src/kernel/permissions.ts";

const pending = "ledger/pending/REQ-0001.cue";
const marker = 'package ledger\npending: "REQ-0001": true\n';
const cli = join(import.meta.dirname, "../../src/main.ts");
const freeAcceptance = `package ledger
paths: {"acceptance/": "free", "data/": "free", "src/": "impl",
        "ledger/": "contract", "mise.toml": "hard", "mise.lock": "hard"}
`;

function project(t: TestContext, files: Record<string, string>) {
  const cwd = mkdtempSync(join(tmpdir(), "whyline-changes-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  const write = (path: string, contents: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), contents);
  };
  const commit = () => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "fixture");
  };
  const check = (entry = cli) => {
    const result = spawnSync(process.execPath, [entry, "check"], { cwd, encoding: "utf8", timeout: 30_000 });
    assert.ifError(result.error);
    return result;
  };
  git("init", "-qb", "main");
  execFileSync(process.execPath, [cli, "init"], { cwd });
  write("ledger/project.cue", 'package ledger\n'
    + 'nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}\n'
    + 'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}\n');
  for (const [name, body] of Object.entries(files)) write(name, body);
  commit();
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  return { cwd, git, write, commit, check };
}

test("whyline init classifies optional layer settings as hard before the files exist", (t) => {
  const { cwd, check } = project(t, {});
  // Both a missing classification and "hard" give the same read-all route.
  const paths = JSON.parse(execFileSync("cue", ["export", "ledger/paths.cue", "-e", "paths"], { cwd, encoding: "utf8" }));
  for (const file of ["oxlint.config.ts", ".dependency-cruiser.cjs", "tsconfig.json"]) {
    assert.equal(paths[file], "hard", file);
    assert.equal(existsSync(join(cwd, file)), false, file);
  }
  const result = check();
  assert.equal(result.status, 0, result.stderr + result.stdout);
});

test("only deletion of a pending marker can accompany implementation changes", async (t) => {
  for (const [operation, status] of [["remove", 0], ["add", 1], ["edit", 1], ["other ledger deletion", 1],
    ["nonmarker inside pending", 1], ["other REQ marker content", 1], ["marker plus definition", 1]] as const) {
    await t.test(operation, (sub) => {
      const files: Record<string, string> = { "src/work.ts": "\n", "ledger/other.cue": "package ledger\n" };
      if (operation !== "add") files[pending] = marker;
      if (operation === "nonmarker inside pending") files["ledger/pending/paths.cue"] = 'package ledger\npaths: "data/": "contract"\n';
      if (operation === "other REQ marker content") {
        files["ledger/pending/REQ-0002.cue"] = files[pending];
        delete files[pending];
      }
      if (operation === "marker plus definition") files[pending] += 'paths: "data/": "contract"\n';
      const repo = project(sub, files);
      repo.write("src/work.ts", "// change\n");
      if (operation === "remove") unlinkSync(join(repo.cwd, pending));
      else if (operation === "nonmarker inside pending") unlinkSync(join(repo.cwd, "ledger/pending/paths.cue"));
      else if (operation === "other REQ marker content") unlinkSync(join(repo.cwd, "ledger/pending/REQ-0002.cue"));
      else if (operation === "marker plus definition") unlinkSync(join(repo.cwd, pending));
      else if (operation === "other ledger deletion") unlinkSync(join(repo.cwd, "ledger/other.cue"));
      else repo.write(pending, marker + "// change\n");
      repo.commit();
      const run = repo.check();
      assert.equal(run.status, status, run.stderr + run.stdout);
      if (status) assert.match(run.stdout, /"rule":"REQ-2cmn".*"verdict":"violation"/);
    });
  }
});

test("mise detects a literal script in a TOML multiline string and array", async (t) => {
  for (const [form, run] of [["string", '"""\nnode tools/lint.ts\n"""'], ["array", '[\n "echo ignore",\n "node tools/lint.ts",\n]']]) {
    await t.test(form, (sub) => {
      const repo = project(sub, {
        "mise.toml": '[tasks.lint]\nrun = ' + run + "\n",
        "ledger/fixtures.cue": 'package ledger\npaths: "tools/": "free"\n',
        "tools/lint.ts": "\n",
        "src/work.ts": "\n",
      });
      repo.write("tools/lint.ts", "// check\n");
      repo.write("src/work.ts", "// implementation\n");
      repo.commit();
      const result = repo.check();
      assert.equal(result.status, 1, result.stderr + result.stdout);
      assert.match(result.stdout, /"rule":"REQ-2cmn".*"id":"tools\/lint\.ts"/);
    });
  }
});

test("acceptance imports and whole literal fixture paths count, but not code samples or folders", async (t) => {
  const read = [
    'import { readFileSync } from "node:fs";',
    'import "./helper.ts";',
    'readFileSync("data/project.json", "utf8");',
    'readFileSync(new URL("../../sample/expected.json", import.meta.url), "utf8");',
    'const example = "from \'../samples/ignored.ts\'";',
    '// readFileSync("data/comment.txt");',
    'const directory = "examples/";',
    'readFileSync(`data/template.json`);',
  ].join("\n");
  for (const [path, status] of [
    ["data/project.json", 1], ["sample/expected.json", 1], ["acceptance/flows/helper.ts", 1], ["data/template.json", 1],
    ["samples/ignored.ts", 0], ["data/comment.txt", 0], ["examples/other.ts", 0],
  ] as const) {
    await t.test(path, (sub) => {
      const repo = project(sub, {
        "ledger/fixtures.cue": 'package ledger\npaths: {"data/": "free", "sample/": "free", "samples/": "free", "examples/": "free"}\n',
        "acceptance/flows/read.test.ts": read,
        [path]: "\n",
        "src/work.ts": "\n",
      });
      repo.write(path, "// dependency change\n");
      repo.write("src/work.ts", "// implementation change\n");
      repo.commit();
      const run = repo.check();
      assert.equal(run.status, status, run.stderr + run.stdout);
      if (status) assert.ok(run.stdout.includes('"id":' + JSON.stringify(path)), run.stdout);
    });
  }
});

test("an acceptance path may be referenced in a different commit than the file", async (t) => {
  const source = "acceptance/flow.test.ts";
  const data = "data/example.json";
  const withPath = 'readFileSync("data/example.json");\n';
  const withoutPath = "// no fixture reference\n";
  for (const added of [true, false]) {
    await t.test(added ? "old reference, newly added file" : "new reference, deleted file", (sub) => {
      const repo = project(sub, {
        // Isolate the finding: an edit of the acceptance test itself must not trigger the rule.
        "ledger/paths.cue": freeAcceptance,
        [source]: added ? withPath : withoutPath,
        ...(added ? {} : { [data]: "{}\n" }),
        "src/work.ts": "\n",
      });
      repo.write(source, added ? withoutPath : withPath);
      if (added) repo.write(data, "{}\n");
      else unlinkSync(join(repo.cwd, data));
      repo.write("src/work.ts", "// implementation change\n");
      repo.commit();
      const run = repo.check();
      assert.equal(run.status, 1, run.stderr + run.stdout);
      assert.match(run.stdout, /"id":"data\/example\.json"/);
    });
  }
});

test("the parser reads references after regexes and resolves module specifiers only from the test folder", async (t) => {
  const contents = 'import "./src/module.ts";\nrequire("./src/common.ts");\n';
  for (const [file, status] of [
    ["data/expected.json", 1], ["src/module.ts", 0], ["src/common.ts", 0],
    ["acceptance/src/module.ts", 1], ["acceptance/src/common.ts", 1],
  ] as const) {
    await t.test(file, (sub) => {
      const repo = project(sub, {
        "ledger/paths.cue": freeAcceptance,
        "acceptance/flow.test.ts": file === "data/expected.json"
          ? 'const quote = /"/;\nreadFileSync("data/expected.json", "utf8");' : contents,
        "acceptance/src/module.ts": "\n",
        "acceptance/src/common.ts": "\n",
        "src/module.ts": "\n",
        "src/common.ts": "\n",
        "data/expected.json": "{}\n",
        "src/work.ts": "\n",
      });
      repo.write(file, "// changed\n");
      repo.write("src/work.ts", "// implementation\n");
      repo.commit();
      const run = repo.check();
      assert.equal(run.status, status, run.stderr + run.stdout);
      if (status) assert.ok(run.stdout.includes('"id":' + JSON.stringify(file)), run.stdout);
    });
  }
});

test("extensionless requires resolve files and directory indexes from each tracked snapshot", async (t) => {
  for (const [path, remove] of [["support/helper.js", false], ["support/group/index.js", true]] as const) {
    await t.test(path, (sub) => {
      const repo = project(sub, {
        "ledger/fixtures.cue": 'package ledger\npaths: "support/": "free"\n',
        "acceptance/flow.test.ts": [
          'import { createRequire } from "node:module";',
          'const require = createRequire(import.meta.url);',
          'require("../support/helper");',
          'require("../support/group");',
        ].join("\n"),
        [path]: "module.exports = 1;\n",
        "src/work.ts": "\n",
      });
      if (remove) unlinkSync(join(repo.cwd, path));
      else repo.write(path, "module.exports = 2;\n");
      repo.write("src/work.ts", "// implementation\n");
      repo.commit();
      const run = repo.check();
      assert.equal(run.status, 1, run.stderr + run.stdout);
      assert.ok(run.stdout.includes('"id":' + JSON.stringify(path)), run.stdout);
      const worktrees = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: repo.cwd, encoding: "utf8" });
      assert.equal(worktrees.split("\n").filter((line) => line.startsWith("worktree ")).length, 1, worktrees);
    });
  }
});

test("untracked and ignored working-tree files cannot hide a committed module", async (t) => {
  for (const ignored of [false, true]) {
    await t.test(ignored ? "ignored" : "untracked", (sub) => {
      const repo = project(sub, {
        "ledger/fixtures.cue": 'package ledger\npaths: {"support/": "free", ".gitignore": "free"}\n',
        "acceptance/flow.test.ts": 'require("../support/helper");',
        "src/work.ts": "\n",
        ...(ignored ? { ".gitignore": "support/helper\n" } : {}),
      });
      repo.write("support/helper.js", "module.exports = 1;\n");
      repo.write("src/work.ts", "// implementation\n");
      repo.commit();
      repo.write("support/helper", "working tree only\n");
      const run = repo.check();
      assert.equal(run.status, 1, run.stderr + run.stdout);
      assert.match(run.stdout, /"id":"support\/helper\.js"/);
    });
  }
});

test("the scan subprocess can read its snapshot but cannot write to it", (t) => {
  const repo = project(t, { "support/input.txt": "fixture" });
  const input = join(repo.cwd, "support/input.txt");
  const output = join(repo.cwd, "support/output.txt");
  const kit = join(import.meta.dirname, "../..");
  const child = spawnSync(process.execPath, [
    ...nodePermissions("scan", [repo.cwd, kit]),
    "--input-type=module", "-e",
    `import { readFileSync, writeFileSync } from "node:fs";
     console.log(readFileSync(process.argv[1], "utf8"));
     writeFileSync(process.argv[2], "not allowed");`,
    input, output,
  ], { cwd: repo.cwd, encoding: "utf8", timeout: 30_000 });
  assert.ifError(child.error);
  assert.equal(child.stdout.trim(), "fixture");
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /ERR_ACCESS_DENIED/);
  assert.equal(existsSync(output), false);
});

const tableFile = "ledger/paths.cue";

function mixedFix(repo: ReturnType<typeof project>): string {
  const result = repo.check();
  assert.equal(result.status, 1, result.stderr + result.stdout);
  const hits = result.stdout.trim().split("\n").map((line) => JSON.parse(line))
    .filter(({ rule }) => rule === "REQ-2cmn");
  assert.equal(hits.length, 1, result.stdout);
  return hits[0].fix;
}

test("the fix names every folder, and replaying it lands the same tree", (t) => {
  const target = project(t, {});
  const replay = project(t, {});
  const tree = (repo: typeof target) => repo.git("rev-parse", "HEAD^{tree}").toString().trim();
  const initial = readFileSync(join(target.cwd, tableFile), "utf8");
  const row = 'paths: "packages/": "impl"\n';
  const files = new Map<string, string>();
  for (let i = 0; i < 9; i++) {
    files.set("rules/test" + i + "/rule.rq", "check\n");
    files.set("src/part" + i + "/index.ts", "impl\n");
  }
  files.set("packages/a.ts", "a\n");
  files.set("packages/b.ts", "b\n");
  for (const [path, body] of files) target.write(path, body);
  target.write(tableFile, initial + row);
  target.commit();
  const fix = mixedFix(target);
  assert.match(fix, /main に入れ/);
  assert.doesNotMatch(fix, /PR|プルリク/);
  for (const dir of new Set([...files.keys()].map(dirname))) {
    assert.ok(fix.includes(dir + "/ の下の "), fix);
  }
  const steps = [...fix.matchAll(/(\d+) 回目：(.*?)。/g)];
  assert.ok(steps.length >= 2, fix);
  for (const [index, [, n, items]] of steps.entries()) {
    assert.equal(Number(n), index + 1);
    for (const item of items.split("、")) {
      if (item === "ledger/paths.cue の「packages/」の行") {
        replay.write(tableFile, initial + row);
        continue;
      }
      const group = /^(\S+\/) の下の (\d+) 件$/.exec(item);
      assert.ok(group, item);
      const paths = [...files.keys()].filter((path) => path.startsWith(group[1]));
      assert.equal(paths.length, Number(group[2]), item);
      for (const path of paths) {
        replay.write(path, files.get(path)!);
        files.delete(path);
      }
    }
    replay.commit();
    const result = replay.check();
    assert.equal(result.status, 0, fix + result.stdout + result.stderr);
    replay.git("update-ref", "refs/remotes/origin/main", "HEAD");
  }
  assert.equal(files.size, 0);
  assert.equal(tree(replay), tree(target));
});

test("row exemptions respect the full base ledger and every name left in HEAD", async (t) => {
  const start = 'package ledger\npaths: {"ledger/": "contract", "ledger/paths.cue": "check", "src/": "impl", '
    + '"docs/": "free", "mise.toml": "hard", "mise.lock": "hard"}\n';
  const child = 'paths: "src/gate/": "check"\n';
  const files = { "src/a.ts": "\n", "docs/data": "\n" };
  for (const [name, before, after, status] of [
    ["a more specific row in another file protects the old check", "", 'paths: "pkg/": "impl"\n', 0],
    ["a tracked free file would become implementation", "", 'paths: "docs/data": "impl"\n', 1],
    ["a longer prefix still covers a file under the removed row", child, "", 1],
    ["a requirement alongside an otherwise valid row", "", 'paths: "pkg/": "impl"\n'
      + 'nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}\n', 1],
    ["a kind for a file that already exists", "", 'kinds: "docs/data": "product"\n', 1],
    ["a new kind for a new file", "", 'kinds: "docs/new": "spec"\n', 0],
  ] as const) {
    await t.test(name, (sub) => {
      const p = project(sub, {
        ...files, [tableFile]: start + before, "pkg/test/a": "\n", "src/gate/a": "\n",
        "ledger/more.cue": 'package ledger\npaths: {"pkg/test/": "check", "src/gate/a": "hard"}\n',
      });
      p.write("src/a.ts", "// changed\n");
      p.write("docs/new", "\n");
      p.write(tableFile, start + after);
      p.commit();
      if (status) mixedFix(p);
      else {
        const run = p.check();
        assert.equal(run.status, 0, run.stdout + run.stderr);
      }
    });
  }
});

test("guard allows a move with its table in one patch, including an uncommitted table", (t) => {
  const p = project(t, { "src/a.ts": "\n" });
  const run = (paths: string[]) => spawnSync(process.execPath, [cli, "guard"], {
    cwd: p.cwd, encoding: "utf8", input: JSON.stringify({
      cwd: p.cwd, hook_event_name: "PreToolUse", tool_name: "apply_patch",
      tool_input: { command: ["*** Begin Patch", ...paths, "*** End Patch"].join("\n") },
    }),
  });
  const move = ["*** Update File: src/a.ts", "*** Move to: packages/a.ts", "@@", "-", "+x"];
  const table = ["*** Update File: ledger/paths.cue", "@@", '+paths: "packages/": "impl"'];
  const patch = run([...move, ...table]);
  assert.equal(patch.status, 0, patch.stderr);
  assert.equal(patch.stdout, "");
  p.write(tableFile, readFileSync(join(p.cwd, tableFile), "utf8").replaceAll('"src/"', '"packages/"'));
  const after = run(move);
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout, "");
  const denied = run([...move, ...table, "*** Update File: rules/x.rq", "@@", "-", "+x"]);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.match(denied.stdout, /main に入れ/);
  assert.doesNotMatch(denied.stdout, /PR|プルリク/);
});

test("an exact free file takes precedence over a package script, a folder does not", (t) => {
  const p = project(t, {
    "package.json": '{"scripts":{"docs":"node docs/read.ts","sample":"node docs/write.ts"}}\n',
    "ledger/more.cue": 'package ledger\npaths: "docs/read.ts": "free"\n',
    "docs/read.ts": "\n", "docs/write.ts": "\n",
  });
  p.write("src/a.ts", "\n");
  p.write("docs/read.ts", "// changed\n");
  p.commit();
  const run = p.check();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  p.write("docs/write.ts", "// changed\n");
  p.commit();
  assert.match(mixedFix(p), /docs\/write\.ts/);
});

test("deleting a nested check and its row keeps the old side and a usable first step", (t) => {
  const file = "src/gate/rule.ts";
  const base = 'package ledger\npaths: {"src/": "impl", "ledger/": "contract", "ledger/paths.cue": "check", '
    + '"mise.toml": "hard", "mise.lock": "hard"}\n';
  const initial = { [tableFile]: base + 'paths: "src/gate/": "check"\n', [file]: "\n", "src/a.ts": "\n" };
  const p = project(t, initial);
  unlinkSync(join(p.cwd, file));
  p.write(tableFile, base);
  p.write("src/a.ts", "a\n");
  p.commit();
  const fix = mixedFix(p);
  assert.match(fix, /1 回目：src\/gate\/rule\.ts、ledger\/paths\.cue のほかの変更。2 回目：src\/a\.ts。/);
  const replay = project(t, initial);
  unlinkSync(join(replay.cwd, file));
  replay.write(tableFile, base);
  replay.commit();
  const first = replay.check();
  assert.equal(first.status, 0, first.stderr + first.stdout);
  replay.git("update-ref", "refs/remotes/origin/main", "HEAD");
  replay.write("src/a.ts", "a\n");
  replay.commit();
  const last = replay.check();
  assert.equal(last.status, 0, last.stderr + last.stdout);
});

test("route keeps table changes visible and puts both paths and kinds first", (t) => {
  const initial = 'package ledger\npaths: {"ledger/": "contract", "mise.toml": "hard", "mise.lock": "hard"}\n';
  const p = project(t, { [tableFile]: initial });
  const route = () => JSON.parse(execFileSync(process.execPath, [cli, "route"], { cwd: p.cwd, encoding: "utf8" }));
  p.write(tableFile, initial + 'paths: "pkg/": "impl"\nkinds: "pkg/": "product"\n');
  p.write("pkg/a.ts", "\n");
  p.commit();
  const added = route();
  assert.equal(added.route, "read-all");
  assert.match(added.reasons[0], /paths .*pkg\/.*impl/);
  assert.match(added.reasons[1], /kinds .*pkg\/.*product/);
  p.git("update-ref", "refs/remotes/origin/main", "HEAD");
  p.write(tableFile, initial + 'paths: "pkg/": "impl"\n');
  p.commit();
  const removed = route();
  assert.equal(removed.route, "read-all");
  assert.match(removed.reasons[0], /ledger\/paths\.cue/);
});
