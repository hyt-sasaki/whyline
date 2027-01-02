import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { changedDefinition, reviewChanges } from "../../src/kernel/changes.ts";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import { committedChanges, losesPaths } from "../../src/kernel/paths.ts";
import { nodePermissions } from "../../src/kernel/permissions.ts";
import { hookAnswer } from "../modules/external/agent-hooks.ts";

const cli = join(import.meta.dirname, "../../src/main.ts");
const mixedRule = "SPEC-2cmn";

// whyline init は 1 回だけ動かし、テストごとに写して使う。
const initialized = mkdtempSync(join(tmpdir(), "whyline-changes-init-"));
after(() => rmSync(initialized, { recursive: true, force: true }));
execFileSync("git", ["init", "-qb", "main"], { cwd: initialized });
execFileSync(process.execPath, [cli, "init"], { cwd: initialized });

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
  const check = (entry = cli, from = cwd) => {
    const result = spawnSync(process.execPath, [entry, "check"], { cwd: from, encoding: "utf8", timeout: 30_000 });
    assert.ifError(result.error);
    return result;
  };
  cpSync(initialized, cwd, { recursive: true });
  write("ledger/project.cue", 'package ledger\n'
    + 'nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}\n'
    + 'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}\n'
    + 'nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["REQ-0001"]}\n');
  for (const [name, body] of Object.entries(files)) write(name, body);
  commit();
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  return { cwd, git, write, commit, check };
}

function violations(stdout: string) {
  return stdout.trim().split("\n").map((line) => JSON.parse(line) as Record<"verdict" | "rule" | "id" | "fix", string>)
    .filter(({ verdict }) => verdict === "violation");
}

test("比較元のコミットを読んでいる途中で止められても、whyline check は利用者のリポジトリを変えない", (t) => {
  const { cwd, git, write, commit } = project(t, {});
  write("ledger/paths.cue", readFileSync(join(cwd, "ledger/paths.cue"), "utf8") + 'paths: "extra/": "impl"\n');
  commit();
  // 取り出したファイルを cue が読むときに、読んでいるプロセスを止める。
  const bin = mkdtempSync(join(tmpdir(), "whyline-changes-bin-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const real = execFileSync("/bin/sh", ["-c", "command -v cue"], { encoding: "utf8" }).trim();
  const temp = join(bin, "tmp");
  mkdirSync(temp);
  writeFileSync(join(bin, "cue"), `#!/bin/sh\ncase "$PWD $*" in *whyline-resolve-*) kill -9 $PPID ;; *) exec "${real}" "$@" ;; esac\n`, { mode: 0o755 });
  const inGit = () => [git("worktree", "list", "--porcelain").toString(), readdirSync(join(cwd, ".git"), { recursive: true, encoding: "utf8" }).sort()];
  const before = inGit();
  const stopped = spawnSync(process.execPath, [cli, "check"], {
    cwd, encoding: "utf8", timeout: 30_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: temp },
  });
  assert.match(stopped.stdout + stopped.stderr, /SIGKILL/);
  assert.deepEqual(inGit(), before);
});

test("whyline init は、任意で足す設定ファイルを、まだなくても package.json と同じ分類にする", (t) => {
  const { cwd, check } = project(t, {});
  const paths = JSON.parse(execFileSync("cue", ["export", "ledger/paths.cue", "-e", "paths"], { cwd, encoding: "utf8" })) as Record<string, string>;
  assert.ok(paths["package.json"]);
  for (const file of ["oxlint.config.ts", ".dependency-cruiser.cjs", ".dependency-cruiser.ts", "tsconfig.json"]) {
    assert.equal(paths[file], paths["package.json"], file);
    assert.equal(existsSync(join(cwd, file)), false, file);
  }
  const result = check();
  assert.equal(result.status, 0, result.stderr + result.stdout);
});

test("当てはまるファイルがない分類の行と、分類のないフォルダーは、それぞれ別のルールの違反になる", (t) => {
  const repo = project(t, {
    "ledger/more.cue": 'package ledger\npaths: "pkg/missing/": "impl"\n',
    "pkg/a.ts": "\n",
  });
  const result = repo.check();
  assert.equal(result.status, 1, result.stderr + result.stdout);
  assert.deepEqual(violations(result.stdout).map(({ rule, id }) => [rule, id]), [
    ["SPEC-8x8h", "pkg/missing/"],
    ["SPEC-zvpj", "pkg/"],
  ]);
});

test("比較元のコミットにも分類がなければ、定義ファイルを変えても、分類をなくした差分とはみなさない", () => {
  assert.equal(losesPaths({}, {}), false);
});

test("ledger/ に足したファイルが分類をすべて無効にしたら、コミットする前でも違反にして、足したファイルを示す", (t) => {
  const repo = project(t, {
    [tableFile]: 'package ledger\nenabled: *true | bool\nif enabled {paths: {"ledger/": "contract"}}\n',
  });
  repo.write("ledger/disable.cue", "package ledger\nenabled: false\n");
  repo.write("ledger/notes.md", "\n");
  const result = repo.check();
  assert.equal(result.status, 1, result.stderr + result.stdout);
  const [{ rule, fix }, ...others] = violations(result.stdout);
  assert.deepEqual([rule, others], ["SPEC-5tdj", []]);
  assert.match(fix, /^ledger\/disable\.cue を足したか/);
});

test("ledger/ の別のファイルにあった分類を消すと違反にして、そのファイルを示す。比較元のコミットの定義を読めなければ評価できない", (t) => {
  // areas.cue は names.cue の定義を使うので、1 つだけでは読めない。
  const repo = project(t, {
    [tableFile]: "package ledger\n",
    "ledger/names.cue": 'package ledger\n_source: "src/"\n',
    "ledger/areas.cue": 'package ledger\npaths: {"ledger/": "contract", (_source): "impl"}\n',
    "src/a.ts": "\n",
  });
  const base = repo.git("rev-parse", "HEAD").toString().trim();
  repo.write("ledger/names.cue", "package ledger\n");
  unlinkSync(join(repo.cwd, "ledger/areas.cue"));
  const removed = repo.check();
  assert.equal(removed.status, 1, removed.stderr + removed.stdout);
  const [{ rule, fix }, ...others] = violations(removed.stdout);
  assert.deepEqual([rule, others], ["SPEC-5tdj", []]);
  assert.match(fix, new RegExp(`git show ${base}:\\./ledger/areas.cue `));
  assert.doesNotMatch(fix, /paths\.cue|names\.cue/);

  // 分類していた実装のファイルも一緒に消したら、分ける順番は示さない。どう分けても最後の回が違反になる。
  unlinkSync(join(repo.cwd, "src/a.ts"));
  repo.commit();
  const mixed = violations(repo.check().stdout);
  assert.deepEqual(new Set(mixed.map((v) => v.rule)), new Set([mixedRule, "SPEC-5tdj"]));
  const split = mixed.find((v) => v.rule === mixedRule)?.fix ?? assert.fail(mixedRule);
  assert.doesNotMatch(split, /回目/);
  assert.match(split, /分類の行を 1 行以上戻して/);

  repo.write("ledger/areas.cue", 'package ledger\npaths: "src/": "unknown"\n');
  repo.commit();
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  repo.write("ledger/areas.cue", "package ledger\n");
  const unreadable = repo.check();
  assert.equal(unreadable.status, 2, unreadable.stderr + unreadable.stdout);
});

test("Git のルートより下のフォルダーでも、差分がなければ whyline check を評価できる。差分があれば評価を止め、分類をなくせば違反にする", (t) => {
  // 分類のない ledger/ だと、比較元のコミットに分類があったかを調べる。
  const repo = project(t, { [tableFile]: "package ledger\n", "src/a.ts": "\n" });
  repo.git("rm", "-rqf", "--cached", ".");
  mkdirSync(join(repo.cwd, "app"));
  for (const name of ["ledger", "src"]) renameSync(join(repo.cwd, name), join(repo.cwd, "app", name));
  repo.commit();
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  const app = join(repo.cwd, "app");
  const same = repo.check(cli, app);
  assert.equal(same.status, 0, same.stderr + same.stdout);

  // 差分のパスはルートから見たもので、分類に当たらない。違反なしとは答えずに止める。
  unlinkSync(join(app, "src/a.ts"));
  repo.commit();
  const changed = repo.check(cli, app);
  assert.equal(changed.status, 2, changed.stderr + changed.stdout);
  assert.match(changed.stderr, /^cannot evaluate: .*下のフォルダー app\/ .*\n次にすること：.*最上位で/);

  // 分類をなくしたことと、その行を書いていたファイルは、下のフォルダーでもわかる。
  repo.write("app/ledger/areas.cue", 'package ledger\npaths: "ledger/": "contract"\n');
  repo.commit();
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  unlinkSync(join(app, "ledger/areas.cue"));
  const [{ rule, fix }, ...others] = violations(repo.check(cli, app).stdout);
  assert.deepEqual([rule, others], ["SPEC-5tdj", []]);
  assert.match(fix, /^ledger\/areas\.cue に、比較元の/);
  // 案内するコマンドは、下のフォルダーでもそのまま動く。
  assert.match(execFileSync("sh", ["-c", /git show \S+/.exec(fix)![0]], { cwd: app, encoding: "utf8" }), /"ledger\/": "contract"/);
});

type Example = {
  path: string;
  check: boolean;
  name?: string;
  // Unspecified contents mean an edit. null means the file is absent in that snapshot.
  before?: string | null;
  after?: string | null;
};

const marker = (id: string) => 'package ledger\npending: "REQ-' + id + '": true\n';
const extra = 'paths: "other/": "contract"\n';
// Give each command its own file so a simpler command cannot hide a missed reference.
const tasks = [
  "node dev/a.ts", "node ./dev/a.ts", 'node "dev/a.ts"', "node 'dev/a.ts'",
  "./dev/a.ts", "true && node dev/a.ts", "node --no-warnings dev/a.ts", "node --import ./tools/x.mjs dev/a.ts",
  "FOO=1 node dev/a.ts", "env X=1 node dev/a.ts", "mise exec -- node dev/a.ts", "timeout 5 node dev/a.ts",
  "(node dev/a.ts)", "if true; then node dev/a.ts; fi", "$(node dev/a.ts)", "npx tsx dev/a.ts",
  "bash -c 'node dev/a.ts'", "env X=1 sh -c 'node dev/a.ts'", "node --import=./tools/y.mjs dev/a.ts",
  "mise x -- node dev/a.ts", "mise exec -c 'node dev/a.ts'", "eval 'node dev/a.ts'", "nice -n 5 node dev/a.ts",
].map((name, i) => {
  const path = `tools/task-${i}.ts`;
  return { name, path, run: name.replace("dev/a.ts", path), check: true };
});
const groups: Record<string, Example[]> = {
  "実装と一緒に変えてよい ledger/ の変更は、実装待ちの印の削除だけ": [
    { name: "印だけのファイルを消すのは、検査側に数えない", path: "ledger/pending/REQ-0001.cue", check: false, before: marker("0001"), after: null },
    { name: "印を足すと、検査側に数える", path: "ledger/pending/REQ-0002.cue", check: true, before: null, after: marker("0002") },
    { name: "印のファイルを書き換えると、検査側に数える", path: "ledger/pending/REQ-0003.cue", check: true, before: marker("0003"), after: marker("0003") + "// change\n" },
    { name: "印でない ledger/ のファイルを消すと、検査側に数える", path: "ledger/other.cue", check: true, before: "package ledger\n", after: null },
    { name: "ledger/pending/ にある、印でないファイルを消すと、検査側に数える", path: "ledger/pending/paths.cue", check: true, before: "package ledger\n" + extra, after: null },
    { name: "別の要件の印が入ったファイルを消すと、検査側に数える", path: "ledger/pending/REQ-0004.cue", check: true, before: marker("0001"), after: null },
    { name: "印のほかに定義も入ったファイルを消すと、検査側に数える", path: "ledger/pending/REQ-0005.cue", check: true, before: marker("0005") + extra, after: null },
  ],
  "mise のタスクが複数行の文字列や配列でも、動かすスクリプトを検査側に数える": [
    { name: "複数行の文字列に書いたスクリプト", path: "tools/string.ts", check: true },
    { name: "配列に書いたスクリプト", path: "tools/array.ts", check: true },
  ],
  "タスクが動かすスクリプトと読み込むモジュールは検査側に数え、コメント、表示する文、スクリプトの引数にあるパスは数えない": [
    ...tasks,
    { path: "tools/x.mjs", check: true },
    { path: "tools/y.mjs", check: true },
    { path: "tools/package.ts", check: true },
    { path: "tools/example.ts", check: false },
    { path: "tools/comment.ts", check: false },
    { path: "tools/argument.ts", check: false },
  ],
  "mise のタスクが、どの書き方やテンプレートで呼んだファイルでも、検査側に数える": [
    ...Object.entries({
      short: "[tasks] に 1 行で書く", steps: "[tasks] に配列で書く", windows: "run_windows に書く", parallel: "parallel に書く", file: "file に書く",
      root: "{{config_root}} から書く", exec: "{{exec(…)}} の中で呼ぶ", branch: "{% if … %} の中で呼ぶ",
    }).map(([id, form]) => ({ name: `${form}と、数える`, path: `tools/mise-${id}.ts`, check: true })),
    { name: "テンプレートの横の文字に名前があるだけなら、数えない", path: "tools/mise-echo.ts", check: false },
  ],
  "タスクがリポジトリの中のコマンドを通してスクリプトを動かすときは、両方を検査側に数える": [
    { path: "tools/rtk", check: true },
    { path: "tools/env", check: true },
    { path: "dev/a.ts", check: true },
    { path: "tools/timeout", check: true },
    { path: "tools/timed.ts", check: true },
  ],
  "フックがシェルに渡す文は中のスクリプトまで検査側に数え、シェルを通さない引数は書いたままのパスとして扱う": [
    { path: "tools/nested.ts", check: true },
    { path: "tools/space ; name.ts", check: true },
    { path: "tools/literal.ts", check: false },
  ],
  "受け入れテストが import するファイルと、文字列全体がパスのファイルは検査側に数え、例のコード、コメント、フォルダー名は数えない": [
    { path: "data/project.json", check: true },
    { path: "sample/expected.json", check: true },
    { path: "acceptance/flows/helper.ts", check: true },
    { path: "data/template.json", check: true },
    { path: "samples/ignored.ts", check: false },
    { path: "data/comment.txt", check: false },
    { path: "examples/other.ts", check: false },
  ],
  "受け入れテストがパスを書いたコミットと、ファイルがあるコミットが違っても、検査側に数える": [
    { name: "前から書いてあったパスに、ファイルを足す", path: "data/added.json", check: true, before: null, after: "{}\n" },
    { name: "新しく書いたパスのファイルを消す", path: "data/deleted.json", check: true, before: "{}\n", after: null },
  ],
  "正規表現のあとに書いたパスも読み取り、モジュールの相対パスはテストのフォルダーからだけたどる": [
    { path: "data/expected.json", check: true, before: "{}\n" },
    { path: "src/module.ts", check: false },
    { path: "src/common.ts", check: false },
    { path: "acceptance/src/module.ts", check: true },
    { path: "acceptance/src/common.ts", check: true },
  ],
  "拡張子を省いた require は、前後それぞれのコミットにあるファイルか、フォルダーの index.js までたどる": [
    { path: "support/helper.js", check: true, before: "module.exports = 1;\n", after: "module.exports = 2;\n" },
    { path: "support/group/index.js", check: true, before: "module.exports = 1;\n", after: null },
  ],
  "Git で管理していない同じ名前のファイルが手元にあっても、コミットしたモジュールを検査側に数える": [
    { name: "管理していないファイルと同じ名前のモジュール", path: "support/untracked.js", check: true, before: null, after: "module.exports = 1;\n" },
    { name: ".gitignore で除いたファイルと同じ名前のモジュール", path: "support/ignored.js", check: true, before: null, after: "module.exports = 1;\n" },
  ],
};

function snapshot(t: TestContext, check: boolean) {
  const examples = Object.values(groups).flat().filter(row => row.check === check);
  const files: Record<string, string> = {
    // A reference must promote a free path to check. Only the control file is always implementation.
    "ledger/paths.cue": `package ledger
paths: {"src/work.ts": "impl", "ledger/": "contract", "mise.toml": "hard", "mise.lock": "hard", ".github/": "hard",
  "src/": "free", "acceptance/": "free", "data/": "free", "sample/": "free", "samples/": "free",
  "examples/": "free", "tools/": "free", "dev/": "free", "support/": "free", ".gitignore": "free",
  "package.json": "hard", ".codex/": "check"}
`,
    "ledger/requests.cue": "package ledger\n" + ["0002", "0003", "0004", "0005"].map(id =>
      `nodes: "REQ-${id}": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}\n`
      + `nodes: "DEC-${id}": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["REQ-${id}"]}\n`).join(""),
    "src/work.ts": "\n",
    "mise.toml": '[tasks.string]\nrun = """\nnode tools/string.ts\n"""\n[tasks.array]\nrun = [\n "echo ignore",\n "node tools/array.ts",\n]\n'
      + `[tasks.commands]\nrun = ${JSON.stringify(tasks.map(task => task.run))}\n`
      + '[tasks.local]\nrun = ["./tools/rtk test", "./tools/env node dev/a.ts", "env ./tools/timeout 5 node tools/timed.ts"]\n'
      + '[tasks]\nshort = "node tools/mise-short.ts"\nsteps = ["node tools/mise-steps.ts"]\n'
      + '[tasks.windows]\nrun = "echo"\nrun_windows = "node tools/mise-windows.ts"\n'
      + '[tasks.parallel]\nrun = [{ task = "other" }, { parallel = ["node tools/mise-parallel.ts"] }]\n'
      + '[tasks.file]\nfile = "tools/mise-file.ts"\n'
      + `[tasks.template]\nrun = ["node {{config_root}}/tools/mise-root.ts", "echo {{ exec(command='node tools/mise-exec.ts') }} tools/mise-echo.ts", "{% if x %}node {{ config_root }}/tools/mise-branch.ts{% endif %}"]\n`
      + '[tasks.other]\nrun = "echo tools/example.ts && node tools/string.ts tools/argument.ts # node tools/comment.ts"\n',
    "package.json": JSON.stringify({ scripts: { test: "env X=1 node tools/package.ts" } }),
    ".codex/hooks.json": JSON.stringify({ hooks: { PreToolUse: [{ hooks: [
      { command: "bash -lc 'node tools/nested.ts'" },
      { command: "node", args: ["${ROOT}/tools/space ; name.ts"] },
      { command: "bash", args: ["-c", "node tools/literal.ts"] },
    ] }] } }),
    "acceptance/flows/read.test.ts": [
      'import { readFileSync } from "node:fs";',
      'import "./helper.ts";',
      'readFileSync("data/project.json", "utf8");',
      'readFileSync(new URL("../../sample/expected.json", import.meta.url), "utf8");',
      'const example = "from \'../samples/ignored.ts\'";',
      '// readFileSync("data/comment.txt");',
      'const directory = "examples/";',
      'readFileSync(`data/template.json`);',
    ].join("\n"),
    "acceptance/flow.test.ts": [
      'const quote = /"/;',
      'readFileSync("data/expected.json", "utf8");',
      'import "./src/module.ts";',
      'import { createRequire } from "node:module";',
      'const require = createRequire(import.meta.url);',
      'require("./src/common.ts");',
      'require("../support/helper");',
      'require("../support/group");',
      'require("../support/untracked");',
      'require("../support/ignored");',
    ].join("\n"),
    "acceptance/cross.test.ts": 'readFileSync("data/added.json");\n',
    "src/module.ts": "\n", "src/common.ts": "\n",
    "acceptance/src/module.ts": "\n", "acceptance/src/common.ts": "\n",
    ".gitignore": "support/ignored\n",
  };
  for (const { path, before } of examples) if (before !== null) files[path] = before ?? "\n";
  const repo = project(t, files);
  repo.write("src/work.ts", "// implementation\n");
  if (check) repo.write("acceptance/cross.test.ts", 'readFileSync("data/deleted.json");\n');
  for (const { path, after } of examples) {
    if (after === null) unlinkSync(join(repo.cwd, path));
    else repo.write(path, after ?? "// change\n");
  }
  repo.commit();
  const paths = repo.git("diff", "--name-only", "--no-renames", "origin/main", "HEAD").toString().trim().split("\n");
  const controls = check ? ["src/work.ts", "acceptance/cross.test.ts"] : ["src/work.ts"];
  assert.deepEqual(paths.sort(), [...controls, ...examples.map(row => row.path)].sort());
  if (check) {
    repo.write("support/untracked", "working tree only\n");
    repo.write("support/ignored", "working tree only\n");
  }

  const result = repo.check();
  assert.equal(result.status, check ? 1 : 0, result.stderr + result.stdout);
  if (check) assert.ok(violations(result.stdout).some(({ rule }) => rule === mixedRule), result.stdout);

  // The mixed-change rule reports only the first path. Compare the full input so that no example masks another.
  const original = process.cwd();
  try {
    process.chdir(repo.cwd);
    const definition = changedDefinition(ledgerFiles("ledger", join(import.meta.dirname, "../../ledger/schema.cue")), committedChanges("origin/main"));
    const changed = JSON.parse(execFileSync("cue", ["export", "-", "-e", "changed"],
      { input: definition, encoding: "utf8" })) as Record<string, string>;
    assert.equal(changed["src/work.ts"], "impl");
    assert.equal(changed["acceptance/cross.test.ts"], undefined);
    const worktrees = repo.git("worktree", "list", "--porcelain").toString();
    assert.equal(worktrees.split("\n").filter(line => line.startsWith("worktree ")).length, 1, worktrees);
    return changed;
  } finally {
    process.chdir(original);
  }
}

let snapshots: { allowed: Record<string, string>; mixed: Record<string, string> } | undefined;
for (const [name, examples] of Object.entries(groups)) {
  test(name, async (t) => {
    // Cache only the two results. The first group can remove both temporary repositories when it ends.
    const { allowed, mixed } = snapshots ??= { allowed: snapshot(t, false), mixed: snapshot(t, true) };
    for (const { path, check, name } of examples) {
      await t.test(name ?? path, () => {
        if (check) assert.equal(mixed[path], "check", path);
        else assert.equal(allowed[path], undefined, path);
      });
    }
  });
}

test("参照を調べる子プロセスは、渡したファイルを読めるが、書き込もうとすると止まる", (t) => {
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
  const hits = violations(result.stdout).filter(({ rule }) => rule === mixedRule);
  assert.equal(hits.length, 1, result.stdout);
  return hits[0].fix;
}

/** リポジトリの中で、プロセスを増やさずに動かす。 */
function inside<T>({ cwd }: ReturnType<typeof project>, run: () => T): T {
  const original = process.cwd();
  process.chdir(cwd);
  try {
    return run();
  } finally {
    process.chdir(original);
  }
}

/** SPEC-2cmn の違反になる差分の直し方を、ルールを評価せずに読む。違反は、ルールが見る changed に両方の側があることで確かめる。 */
function splitOf(repo: ReturnType<typeof project>): string {
  let fix = "";
  const definition = inside(repo, () => changedDefinition(ledgerFiles("ledger", join(import.meta.dirname, "../../ledger/schema.cue")),
    committedChanges("refs/remotes/origin/main"), undefined, true, (text) => { fix = text; }));
  const changed = JSON.parse(definition.slice(definition.indexOf("{"))) as Record<string, string>;
  assert.deepEqual([...new Set(Object.values(changed))].sort(), ["check", "impl"]);
  return fix;
}

test("検査側と実装側が混ざった変更を、直し方のとおりに分けて入れると、どの回も検査に通り、最後は同じ中身になる", (t) => {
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

test("分類の行を実装と一緒に変えてよいかは、比較元のコミットの分類と、変更後に残るファイルで決まる", async (t) => {
  const start = 'package ledger\npaths: {"ledger/": "contract", "ledger/paths.cue": "check", "src/": "impl", '
    + '"docs/": "free", "mise.toml": "hard", "mise.lock": "hard", ".github/": "hard"}\n';
  const child = 'paths: "src/gate/": "check"\n';
  const files = { "src/a.ts": "\n", "docs/data": "\n" };
  for (const [name, before, after, status] of [
    ["新しい行が広くても、別のファイルの細かい行が検査側の分類を保っていれば、一緒に変えてよい", "", 'paths: "pkg/": "impl"\n', 0],
    ["前からある free のファイルが実装側に変わる行は、一緒に変えられない", "", 'paths: "docs/data": "impl"\n', 1],
    ["消した行が検査側にしていたファイルが残るなら、一緒に変えられない", child, "", 1],
    ["足してよい行でも、要件の定義が一緒に入っていれば、一緒に変えられない", "", 'paths: "pkg/": "impl"\n'
      + 'nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}\n', 1],
    ["足してよい行でも、要件の書き方の制約を緩める変更が一緒に入っていれば、評価できないとして止める", '#Req: {statement: =~"^s{1}$", ...}\n', '#Req: {statement: =~"^s{1,}$", ...}\npaths: "pkg/": "impl"\n', 2],
    ["前からあるファイルの種類を足す行は、一緒に変えられない", "", 'kinds: "docs/data": "product"\n', 1],
    ["新しいファイルの種類を足す行は、一緒に変えてよい", "", 'kinds: "docs/new": "spec"\n', 0],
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
      if (status === 2) mixedFix(p);
      else if (status) assert.ok(splitOf(p));
      else {
        const run = p.check();
        assert.equal(run.status, 0, run.stdout + run.stderr);
      }
    });
  }
});

test("比較元のコミットの分類が壊れていても、直すだけの差分は検査に通り、実装を混ぜると違反になる", (t) => {
  const rows = 'package ledger\npaths: {"ledger/": "contract", "ledger/paths.cue": "check", "src/": "impl", "mise.toml": "hard", "mise.lock": "hard", ".github/": "hard"}\nreads: "ledger/": "drift"\n';
  const p = project(t, { [tableFile]: rows + 'paths: "src/": "check"\n', "src/a.ts": "\n", "src/b.ts": "\n" });
  p.write(tableFile, rows);
  p.commit();
  const fixed = p.check();
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  // whyline route は、比較元の側がわからないので「差分を読む」に入れる。
  assert.deepEqual(inside(p, () => reviewChanges("refs/remotes/origin/main"))?.paths, [{ path: tableFile, mode: "diff" }]);
  // 消したファイルの側は比較元の分類で決めるので、読めない分類を空とみなすと見落とす。
  unlinkSync(join(p.cwd, "src/b.ts"));
  p.commit();
  assert.match(splitOf(p), /直す変更だけを main に入れて/);
});

test("分類の行が ledger/ の別のファイルにあっても、通る順番を示す。そのファイルだけで読めなければ、順番を示さない", (t) => {
  const p = project(t, { "ledger/more.cue": 'package ledger\npaths: "packages/": "impl"\n', "packages/a.ts": "1\n" });
  p.git("mv", "packages", "lib");
  p.write("ledger/more.cue", 'package ledger\npaths: "lib/": "impl"\n');
  p.commit();
  assert.match(splitOf(p), /^3 回.*1 回目：packages\/a\.ts。2 回目：ledger\/more\.cue。3 回目：lib\/a\.ts。$/);
  p.write("ledger/more.cue", 'package ledger\npaths: (_lib): "impl"\n');
  p.write("ledger/name.cue", 'package ledger\n_lib: "lib/"\n');
  p.commit();
  assert.match(splitOf(p), /ledger\/ の分類の行（paths、kinds、reads）の変更だけを main に入れて/);
});

test("読み方（reads）の行があっても、新しい場所の分類は実装と一緒に足せる。読み方の行を変えると、移す前に消して、移したあとに足す順番を示す", (t) => {
  const rows = (ui: string) => `package ledger\npaths: {"ledger/": "contract", "ledger/paths.cue": "check", "src/": "impl", "docs/": "free", "mise.toml": "hard", "mise.lock": "hard", ".github/": "hard"}\nreads: "src/${ui}/": "drift"\n`;
  const initial = { [tableFile]: rows("ui"), "src/ui/a.ts": "1\n" };
  const p = project(t, initial);
  p.write(tableFile, rows("ui") + 'paths: "pkg/": "impl"\n');
  p.write("pkg/a.ts", "\n");
  p.commit();
  const run = p.check();
  assert.equal(run.status, 0, run.stdout + run.stderr);

  // 読み方の行は、新しい場所のものでも、一緒に足せる行に入らない。
  p.write(tableFile, rows("ui") + 'paths: "pkg/": "impl"\nreads: "pkg/": "drift"\n');
  p.commit();
  assert.match(splitOf(p), /^2 回.*1 回目：ledger\/paths\.cue の「pkg\/」の行。2 回目：pkg\/a\.ts。$/);

  const moved = project(t, initial);
  moved.git("mv", "src/ui", "src/view");
  moved.write(tableFile, rows("view"));
  moved.commit();
  assert.match(splitOf(moved), /^3 回.*1 回目：ledger\/paths\.cue の「src\/ui\/」の行。2 回目：src\/ui\/a\.ts、src\/view\/a\.ts。3 回目：ledger\/paths\.cue の「src\/view\/」の行。$/);
});

test("ファイルの移動と分類の行を 1 回の編集で変えるときも、分類を先に直してコミットしていないときも、guard は止めない", (t) => {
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
  assert.equal(hookAnswer(denied.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.match(denied.stdout, /main に入れ/);
  assert.doesNotMatch(denied.stdout, /PR|プルリク/);
});

test("package.json のスクリプトが動かすファイルは、ファイル名で free にしてあれば実装と一緒に変えられ、フォルダーで free にしてあるだけなら変えられない", (t) => {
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

test("検査側のファイルをその分類の行と一緒に消すと、消す前の分類で数え、案内のとおりに 2 回に分ければ検査に通る", (t) => {
  const file = "src/gate/rule.ts";
  const base = 'package ledger\npaths: {"src/": "impl", "ledger/": "contract", "ledger/paths.cue": "check", '
    + '"mise.toml": "hard", "mise.lock": "hard", ".github/": "hard"}\n';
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

test("分類の行を変えると、whyline route は全部読むと判定し、paths と kinds の変更を理由の先頭に出す", (t) => {
  const initial = 'package ledger\npaths: {"ledger/": "contract", "mise.toml": "hard", "mise.lock": "hard", ".github/": "hard"}\n';
  const p = project(t, { [tableFile]: initial, "package.json": "null\n" }); // JSON として正しいので、タスクがないものとして読む。
  const route = () => JSON.parse(execFileSync(process.execPath, [cli, "route"], { cwd: p.cwd, encoding: "utf8" })) as { route: string; reasons: string[] };
  p.write(tableFile, initial + 'paths: "pkg/": "impl"\nkinds: "pkg/": "product"\n');
  p.write("pkg/a.ts", "\n");
  p.commit();
  const added = route();
  assert.equal(added.route, "diff");
  assert.match(added.reasons[0], /paths .*pkg\/.*impl/);
  assert.match(added.reasons[1], /kinds .*pkg\/.*product/);
  p.git("update-ref", "refs/remotes/origin/main", "HEAD");
  p.write(tableFile, initial + 'paths: "pkg/": "impl"\n');
  p.commit();
  const removed = route();
  assert.equal(removed.route, "diff");
  assert.match(removed.reasons[0], /ledger\/paths\.cue/);
});
