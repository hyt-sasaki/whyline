import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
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
  return { cwd, write, commit, check };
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
