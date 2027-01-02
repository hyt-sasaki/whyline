import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { offlineCue } from "../../modules/external/cue.ts";
import { diffFiles, extractArchive, fixedCommitTime, gitOutput, offlineGit } from "../../modules/external/git.ts";

const root = join(import.meta.dirname, "../../..");
const goal = 'nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}';
const req = 'nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}';
const group = 'nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001"]}';
const decision = (id: string, depends: string[] = [], status = "agreed") =>
  `nodes: "DEC-${id}": {kind: "Decision", title: "d", status: "${status}", reversibility: "easy", why: "w", depends_on: ${JSON.stringify(depends)}}`;
const unexplained = [goal, req, group].join("\n");
const valid = unexplained + "\n" + decision("0003", ["REQ-0001"]);
const done = goal.replace("active", "done");
const planned = 'nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}';

const paths = `package ledger
paths: "ledger/": "contract"
paths: "ledger/paths.cue": "check"
paths: "rules/": "check"
paths: "src/": "impl"
paths: "acceptance/": "contract"
`;
const base = { "ledger/paths.cue": paths, "rules/x.rq": "SELECT ?id WHERE { ?id ?p ?o }\n", "src/a.ts": "export const a = 1;\n" };
const edit = { "src/a.ts": "export const a = 2;\n" };
const testImport = 'import { test } from "node:test";\nimport { a } from "../src/a.ts";\n'
  + 'test("positive", () => { if (a <= 0) throw new Error("expected a positive value"); });\n';

// Supply the same input on both sides, independently of either commit's fixtures.
type Files = Record<string, string>;
type Scene = { name: string; ledger?: string; args?: string[]; stdin?: string; base?: Files; change?: Files };
export const scenes: Scene[] = [
  { name: "正常な定義ファイル", ledger: valid },
  { name: "項目のない定義ファイル", ledger: "nodes: {}" },
  { name: "知らない欄を 1 つ書く", ledger: goal + '\nnodes: "GOAL-0001": extra: true' },
  { name: "閉じかっこを書き忘れる", ledger: "nodes: {" },
  { name: "ID の桁が足りない", ledger: goal.replace("0001", "001") },
  { name: "GOAL の状態を書き間違える", ledger: goal.replace("active", "actve") },
  { name: "GOAL に必須の欄がない", ledger: 'nodes: "GOAL-0001": kind: "Goal"' },
  { name: "REQ の参照先がない", ledger: req },
  { name: "GROUP の参照先がない", ledger: group },
  { name: "決定の参照先がない", ledger: decision("0001", ["DEC-9999"]) },
  { name: "受け入れテストがない", ledger: valid.replace("manual", "test") },
  { name: "要件を足す理由の決定がない", ledger: unexplained },
  { name: "確認の方法に rule を選ぶ", ledger: valid.replace("manual", "rule") },
  { name: "実装待ちの印がある", ledger: valid + '\npending: "REQ-0001": true' },
  { name: "完了条件のない GOAL が完了済み", ledger: done },
  { name: "次の GOAL を始められる", ledger: done + "\n" + planned },
  { name: "決定が自分自身を参照する", ledger: decision("0001", ["DEC-0001"]) },
  { name: "2 つの決定が循環する", ledger: decision("0001", ["DEC-0002"]) + "\n" + decision("0002", ["DEC-0001"]) },
  { name: "未合意の決定に依存する", ledger: decision("0001", ["DEC-0002"]) + "\n" + decision("0002", [], "provisional") },
  { name: "置き換え済みの決定に依存する", ledger: decision("0001", ["DEC-0002"]) + "\n" + decision("0002", [], "superseded") },
  { name: "定義ファイルのフォルダーがない" },
  { name: "基点が見つからない", ledger: valid, args: ["check", "--base", "missing"] },
  { name: "空のリポジトリを初期化する", args: ["init"] },
  { name: "定義ファイルがある所を初期化する", ledger: valid, args: ["init"] },
  { name: "コマンドを指定しない", args: [] },
  { name: "GOAL の影響を調べる", ledger: valid, args: ["query", "impact", "GOAL-0001"] },
  { name: "次に始める GOAL を調べる", ledger: done + "\n" + planned, args: ["query", "roadmap"] },
  { name: "差分のない PR の読み方を調べる", ledger: valid, args: ["route"] },
  { name: "受け入れテストが 0 本", ledger: valid, args: ["test"] },
  { name: "編集前のフックに必須の欄がない", args: ["guard"], stdin: "{}" },
  { name: "検査側と実装側を一緒に変える", ledger: valid, base,
    change: { ...edit, "rules/x.rq": "SELECT DISTINCT ?id WHERE { ?id ?p ?o }\n" } },
  { name: "分類の行とその行に当たる実装を足す", ledger: valid, base,
    change: { "ledger/paths.cue": paths + 'paths: "packages/": "impl"\n', "packages/a.ts": "export const a = 1;\n" } },
  { name: "受け入れテストが import する実装と別の実装を変える", ledger: valid.replace("manual", "test"),
    base: { ...base, "src/b.ts": "export const b = 1;\n", "acceptance/REQ-0001.a.test.ts": testImport },
    change: { ...edit, "src/b.ts": "export const b = 2;\n" } },
  { name: "どのファイルにも当たらない分類の行を足す", ledger: valid, base,
    change: { "ledger/paths.cue": paths + 'paths: "src/missing/": "impl"\n' } },
  { name: "失敗する受け入れテストを足す", ledger: valid.replace("manual", "test"), base, args: ["test"],
    change: { "acceptance/REQ-0001.fail.test.ts": 'import { test } from "node:test";\ntest("example", () => { throw new Error("failed"); });\n' } },
];

function environment(dir: string) {
  return {
    PATH: process.env.PATH, HOME: dir, TMPDIR: dir, ...offlineGit, ...fixedCommitTime, ...offlineCue,
    // Old launchers lack this switch. Node's own permission warning embeds a fresh PID.
    NODE_OPTIONS: "--disable-warning=PERM0002",
  };
}

// Only run trusted local revisions. Use the same Node entry point as check:ledger, never npm scripts or hooks.
function prepare(ref: string, dir: string) {
  mkdirSync(dir);
  const kit = join(dir, "kit");
  mkdirSync(kit);
  const env = environment(dir);
  const options = { cwd: root, env, stdio: "pipe" } as const;
  const sha = gitOutput(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
    { ...options, maxBuffer: 32 * 1024 * 1024 }).trim();
  extractArchive(sha, ["src", "rules", "ledger/schema.cue", "package.json"], kit, options);
  // Node checks real paths for Wasm and for the native bindings used to scan acceptance imports.
  type Package = { version: string; dependencies: Record<string, string>; optionalDependencies: Record<string, string> };
  const pkg = (path: string) => JSON.parse(readFileSync(join(path, "package.json"), "utf8")) as Package;
  const copy = (name: string, version: string) => {
    const source = join(root, "node_modules", name);
    const installed = pkg(source);
    if (installed.version !== version) throw new Error(`${ref} と手元の ${name} の版が違います。`);
    cpSync(source, join(kit, "node_modules", name), { recursive: true });
    return installed;
  };
  const deps = pkg(kit).dependencies;
  copy("oxigraph", deps.oxigraph);
  for (const name of ["oxc-parser", "oxc-resolver"]) {
    if (!deps[name]) continue;
    const bindings = copy(name, deps[name]).optionalDependencies;
    for (const binding of Object.keys(bindings)) {
      if (existsSync(join(root, "node_modules", binding))) copy(binding, bindings[binding]);
    }
  }
  return { dir, cli: join(kit, "src/main.ts") };
}

type Result = { stdout: string; stderr: string; code: number } | { unavailable: string };

export function normalize(text: string, dir: string) {
  return text.replaceAll(dir, "<tmp>").replace(/("elapsedMs"\s*:\s*)\d+(?:\.\d+)?(?=\s*[,}])/g, '$1"<時間>"');
}

export function createRepo(cwd: string, scene: Pick<Scene, "ledger" | "base" | "change">) {
  const env = environment(cwd);
  mkdirSync(cwd);
  if (scene.ledger !== undefined) {
    mkdirSync(join(cwd, "ledger"));
    writeFileSync(join(cwd, "ledger/project.cue"), `package ledger\n\n${scene.ledger}\n`);
  }
  const git = (...args: string[]) => gitOutput(args, { cwd, env, stdio: "pipe" });
  git("init", "-q", "-b", "main", "--template=");
  const commit = (files: Files) => {
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), contents);
    }
    git("add", "-A");
    git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture", "--allow-empty");
  };
  commit(scene.base ?? {});
  if (scene.change) {
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-q", "-c", "change");
    commit(scene.change);
  }
}

async function run({ cli, dir }: ReturnType<typeof prepare>, index: number, scene: Scene & { args: string[] }): Promise<Result> {
  const cwd = join(dir, String(index));
  const env = environment(dir);
  createRepo(cwd, scene);
  const args = scene.args;
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [cli, ...args], { cwd, env, timeout: 5000 }, (error, stdout, stderr) => {
      const code = error ? error.code : 0;
      if (typeof code !== "number") {
        resolve({ unavailable: normalize(error?.signal ?? error?.message ?? "起動失敗", dir) });
        return;
      }
      // A violation (1) or a deliberate bad input (2) is an observation. A missing command isn't.
      if ((code === 2 && args.length > 0 && stderr.includes("Usage: whyline ")) ||
          (code !== 0 && /(?:^Node\.js v\d+\.|spawn(?:Sync)? \S+ ENOENT)/m.test(stderr))) {
        resolve({ unavailable: normalize(stderr, dir) });
        return;
      }
      resolve({ code, stdout: normalize(stdout, dir), stderr: normalize(stderr, dir) });
    });
    child.stdin?.end(scene.stdin);
  });
}

function diff(dir: string, before: string, after: string) {
  writeFileSync(join(dir, "before.txt"), before);
  writeFileSync(join(dir, "after.txt"), after);
  const output = diffFiles(dir, environment(dir), "before.txt", "after.txt");
  // Omit file names, hashes and context. Keep line order, duplicates and missing final newlines.
  return output.slice(output.indexOf("@@")).replace(/^(@@ .*? @@).*$/gm, "$1").replace(/\n$/, "");
}

type Pair = { name: string; before: Result; after: Result };
export function markdown(dir: string, pairs: Pair[]) {
  const sections: string[] = [];
  let compared = 0;
  let changed = 0;
  for (const { name, before, after } of pairs) {
    const changes: string[] = [];
    if ("unavailable" in before || "unavailable" in after) {
      for (const [side, result] of [["変更前", before], ["変更後", after]] as const) {
        if ("unavailable" in result) changes.push(`${side}を実行できず、比べられない\n\n    ` + result.unavailable.trim().replaceAll("\n", "\n    "));
      }
    } else {
      compared++;
      if (before.code !== after.code) changes.push(`終了コード ${before.code} → ${after.code}`);
      for (const channel of ["stdout", "stderr"] as const) {
        if (before[channel] === after[channel]) continue;
        changes.push([channel, "", "```diff", diff(dir, before[channel], after[channel]), "```"].join("\n"));
      }
      if (changes.length) changed++;
    }
    if (changes.length) sections.push([`### ${name}`, ...changes].join("\n\n"));
  }
  if (compared && !changed) sections.unshift(`比較できた ${compared} 場面は違いなし`);
  return sections.join("\n\n");
}

async function compare([base, head, ...extra]: string[]) {
  if (!base || !head || extra.length) throw new Error("使い方: mise run output:diff -- <base> <head>");
  const dir = mkdtempSync(join(tmpdir(), "whyline-output-"));
  try {
    const before = prepare(base, join(dir, "before"));
    const after = prepare(head, join(dir, "after"));
    const pairs: Pair[] = [];
    for (const [i, scene] of scenes.entries()) {
      const input = { args: ["check"], ...scene };
      const [a, b] = await Promise.all([run(before, i, input), run(after, i, input)]);
      const command = ["whyline", ...input.args].join(" ");
      pairs.push({ name: `${scene.name}（\`${command}\`）`, before: a, after: b });
    }
    console.log(markdown(dir, pairs));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await compare(process.argv.slice(2));
  } catch (error) {
    console.error("比べられない", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
