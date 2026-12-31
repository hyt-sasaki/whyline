import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, lstatSync, mkdtempDisposableSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { repo } from "../.github/workflows/required-checks.ts";
import { ledgerFiles, ruleReq } from "../src/kernel/graph.ts";
import { baseCommit } from "./external/check-base.ts";
import { exportCue, offlineCue } from "./external/cue.ts";
import { extractArchive, gitOutput, localGit, offlineGit } from "./external/git.ts";

const options = { timeout: 30_000, maxBuffer: 32 * 1024 * 1024, stdio: "pipe" } as const;
const list = (cwd: string, ...args: string[]) => gitOutput(args, { ...options, cwd }).split("\0").filter(Boolean);
const id = (path: string) => path.startsWith("acceptance/") ? ruleReq(basename(path)) : undefined;
type Change = { path: string; before: boolean; after: boolean };
type Timing = { path: string; before?: number; after?: number; pending?: boolean };

export const timeLabel = "検査の時間：";
export const savingsLabel = "同じ分の短縮：";
export const savingsThreshold = 2;

// Match whyline test and check:dev-tools. A rename can cross their boundaries.
const isTest = (path: string) => path.endsWith(".test.ts") &&
  (path.startsWith("acceptance/") || path.startsWith("dev/") || dirname(path) === ".github/workflows");

export function changedTests(root: string, base: string, head?: string): Change[] {
  const files = list(root, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z",
    base, ...(head ? [head] : []), "--");
  const statuses = new Map<string, string>();
  for (let i = 0; i < files.length; i += 2) statuses.set(files[i + 1], files[i]);
  if (!head) {
    for (const path of list(root, "ls-files", "--others", "--exclude-standard", "-z")) {
      // A deletion in the index can have a replacement in the working tree.
      statuses.set(path, statuses.has(path) ? "M" : "A");
    }
  }
  const changes: Change[] = [];
  const markers = new Set<string>();
  for (const [path, status] of statuses) {
    const marker = /^ledger\/pending\/([^/]+)\.cue$/.exec(path)?.[1];
    if (marker && (status === "A" || status === "D")) markers.add(marker);
    if (!isTest(path)) continue;
    if (!/^[ADM]$/.test(status)) throw new Error(path + " の変更を確認できません（" + status + "）。");
    changes.push({ path, before: status !== "A", after: status !== "D" });
  }
  // All added, deleted and edited tests are already accounted for. Look up unchanged tests once.
  if (markers.size) {
    for (const path of list(root, "ls-tree", "-r", "--name-only", "-z", base, "--", "acceptance/")) {
      const req = id(path);
      if (req && markers.has(req) && isTest(path) && !statuses.has(path)) {
        changes.push({ path, before: true, after: true });
      }
    }
  }
  return changes;
}

function copyWorkingTree(root: string, cwd: string) {
  const paths = new Set([""]);
  for (let path of list(root, "ls-files", "-co", "--exclude-standard", "-z")) {
    // A node_modules symlink does not match a directory-only ignore pattern.
    if (path === "node_modules" || path.startsWith("node_modules/")) continue;
    while (path !== "." && !paths.has(path)) {
      paths.add(path);
      path = dirname(path);
    }
  }
  // Walk the tree once without following a link that replaced a tracked directory.
  cpSync(root, cwd, { recursive: true, verbatimSymlinks: true, filter: file => paths.has(relative(root, file)) });
}

// Only trusted local code. Give each side its own Git objects, home, temporary files and compile cache.
function prepare(root: string, dir: string, commit: string, working: boolean) {
  const cwd = join(dir, "repo");
  const env: NodeJS.ProcessEnv = { ...process.env, ...offlineGit, ...localGit, ...offlineCue, HOME: dir, TMPDIR: dir };
  for (const name of gitOutput(["rev-parse", "--local-env-vars"], { cwd: root }).trim().split("\n")) delete env[name];
  delete env.NODE_TEST_CONTEXT;
  if (env.NODE_COMPILE_CACHE) env.NODE_COMPILE_CACHE = join(dir, "cache");
  const git = (...args: string[]) => gitOutput(args, { ...options, cwd, env });
  gitOutput(["clone", "-q", "--no-hardlinks", "--no-checkout", "--template=", "--", root, cwd], { ...options, env });
  git("remote", "remove", "origin");
  git("update-ref", "--no-deref", "HEAD", commit);
  git("update-ref", "refs/remotes/origin/main", commit);
  git("read-tree", commit);
  if (working) copyWorkingTree(root, cwd);
  else extractArchive(commit, [], cwd, { ...options, cwd, env });

  const lock = (repo: string) => readFileSync(join(repo, "package-lock.json"));
  if (!lock(root).equals(lock(cwd))) throw new Error(commit + " と手元の package-lock.json が違うため、同じ依存で測れません。");
  // whyline check grants read access to the copy. A link to the original installation breaks that permission.
  const modules = join(cwd, "node_modules");
  if (lstatSync(modules, { throwIfNoEntry: false })) throw new Error(commit + " に node_modules が含まれています。");
  cpSync(realpathSync(join(root, "node_modules")), modules, { recursive: true, verbatimSymlinks: true });
  return { cwd, env };
}

// As in REQ-3xr7.scaling.test.ts, the last line of times includes the processes the test waited for.
function cpuMs(times: string): number {
  const [shell, children, ...extra] = times.trimEnd().split(/\r?\n/);
  const pair = /^(\d+)m(\d+(?:\.\d+)?)s[ \t]+(\d+)m(\d+(?:\.\d+)?)s$/;
  const match = pair.exec(children);
  if (!pair.test(shell) || !match || extra.length) throw new Error("times から CPU 秒を読み取れません。");
  const [um, us, sm, ss] = match.slice(1).map(Number);
  const ms = Math.round(((um + sm) * 60 + us + ss) * 1000);
  if (!Number.isSafeInteger(ms) || us >= 60 || ss >= 60) throw new Error("times の CPU 秒が不正です。");
  return ms;
}

type Run = Pick<SpawnSyncReturns<string>, "error" | "status" | "signal" | "stdout" | "stderr" | "output">;

// #361 added pending tests. Require the same per-file summary and test outcomes that whyline test's reporter emits.
export function measuredMs(file: string, pending: boolean, run: Run) {
  if (run.error) throw run.error;
  if (run.signal) throw new Error("テストが中断されました（" + run.signal + "）。");
  const reports: { file?: string; result?: string }[] = run.stdout.split("\n").filter(Boolean).map(line => JSON.parse(line));
  const summaries = reports.filter(row => row.file !== undefined);
  const tests = reports.filter(row => row.file === undefined);
  if (run.status !== (pending ? 1 : 0) || summaries.length !== 1 || summaries[0].file !== file ||
    !tests.length || tests.some(row => row.result !== (pending ? "fail" : "pass"))) {
    throw new Error("テストが完了しないか、結果が想定と違います（終了コード " + run.status + "）。\n" +
      (run.stderr + run.stdout).slice(-2000));
  }
  return cpuMs(run.output[3] ?? "");
}

function measure(root: string, commit: string, working: boolean, paths: string[]) {
  const times = new Map<string, { ms: number; pending: boolean }>();
  if (!paths.length) return times;
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-tests-time-"));
  const { cwd, env } = prepare(root, realpathSync(dir.path), commit, working);
  const pending: Record<string, boolean> = paths.some(id)
    ? JSON.parse(exportCue([...ledgerFiles(join(cwd, "ledger")), "-e", "pending"], { cwd })) : {};
  const reporter = import.meta.resolve("../src/tools/test.ts");
  for (const path of paths) {
    try {
      const file = join(cwd, path);
      if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw new Error("通常のファイルではありません。");
      const result = spawnSync(join(import.meta.dirname, "external/test-time.sh"), [process.execPath, reporter, file], {
        cwd, env, stdio: ["ignore", "pipe", "pipe", "pipe"], encoding: "utf8", maxBuffer: options.maxBuffer, timeout: 180_000,
      });
      const req = id(path);
      const waiting = req !== undefined && pending[req] === true;
      times.set(path, { ms: measuredMs(file, waiting, result), pending: waiting });
    } catch (error) {
      throw new Error((working ? "手元" : commit) + " の " + path + "：" + (error instanceof Error ? error.message : error));
    }
  }
  return times;
}

const seconds = (ms: number) => (ms / 1000).toFixed(3).replace(/0{1,2}$/, "");
const signed = (ms: number) => (ms > 0 ? "+" : "") + seconds(ms);
const show = (ms?: number) => ms === undefined ? "なし" : seconds(ms);

export function report(rows: Timing[]) {
  let total = 0;
  const estimate = rows.some(row => row.pending);
  const lines: string[] = [];
  const details: string[] = [];
  for (const { path, before, after, pending } of rows) {
    const delta = (after ?? 0) - (before ?? 0);
    total += delta;
    const name = JSON.stringify(path).slice(1, -1).replace(/[\u2028\u2029]/g, " ");
    lines.push(name + "：" + show(before) + " → " + show(after) + "（" + signed(delta) + " CPU 秒）");
    details.push((id(path) ?? name) + " " + (pending ? "起動 回" : signed(delta)));
  }
  if (estimate) lines.push("実装待ちのテストは途中で止まった値なので、起動の回数 × 0.4 で見積もってください。");
  if (rows.length) lines.push(`pr-writing の「検査の時間」を参照してください。https://github.com/${repo}/blob/main/.apm/skills/pr-writing/SKILL.md#検査の時間`);
  lines.push(timeLabel + (estimate ? "見積もり +" : signed(total)) + " CPU 秒（" +
    (details.join("、") || "対象のテストに変更なし") + "）。" + (estimate || total >= savingsThreshold * 1000 ? savingsLabel : ""));
  return lines.join("\n");
}

export function compare(root: string, [from, to, ...extra]: string[]) {
  if (extra.length || from === "" || to === "") throw new Error("使い方：mise run tests:time -- [比較元のコミット [比較先のコミット]]");
  const resolve = (ref: string) => gitOutput(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"],
    { ...options, cwd: root }).trim();
  const base = from ? resolve(from) : baseCommit(root);
  const head = resolve(to ?? "HEAD");
  const changes = changedTests(root, base, to ? head : undefined);
  const lines = ["比較元のコミット：" + base,
    "比較先：" + (to ? head : "手元（HEAD " + head + "、未コミットの変更と Git が無視しない未追跡ファイルを含む）")];
  const before = measure(root, base, false, changes.filter(c => c.before).map(c => c.path));
  const after = measure(root, head, !to, changes.filter(c => c.after).map(c => c.path));
  if (changes.length) lines.push(
    "各コピーで Node.js " + process.version + " と手元の node_modules を使い、node --test で 1 本ずつ 1 回実行。",
    "times の CPU 秒は子プロセスを含み、コピーの準備は含みません。",
  );
  lines.push(report(changes.map(({ path }) => ({
    path, before: before.get(path)?.ms, after: after.get(path)?.ms, pending: after.get(path)?.pending,
  }))));
  return lines.join("\n");
}

if (import.meta.main) {
  try {
    console.log(compare(process.cwd(), process.argv.slice(2)));
  } catch (error) {
    console.error("検査の時間を比較できません。", error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
