import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdtempDisposableSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { ledgerFiles, ruleReq } from "../../../src/kernel/graph.ts";
import { pendingMarkerId } from "../../../src/kernel/paths.ts";
import type { TestReport } from "../../../src/kernel/test-report.ts";
import { baseCommit } from "../../modules/external/check-base.ts";
import { offlineCue, readCue } from "../../modules/external/cue.ts";
import { blobsAt, changedFiles, extractArchive, filesAt, gitOutput, localGit, offlineGit } from "../../modules/external/git.ts";
import { localMise, taskCommand } from "../../modules/external/mise.ts";
import { checkTaskFiles, checkTasks } from "../../modules/github/check-tasks.ts";

const options = { timeout: 30_000, maxBuffer: 32 * 1024 * 1024, stdio: "pipe" } as const;
const id = (path: string) => path.startsWith("acceptance/") ? ruleReq(basename(path)) : undefined;
// A task is a check that GitHub runs, and its path is the task name.
type Change = { path: string; before: boolean; after: boolean; task?: true };
type Timing = { path: string; before?: number; after?: number; pending?: boolean; task?: true };
type Times = Map<string, { ms: number; pending: boolean }>;

export const timeLabel = "検査の時間：";
export const savingsLabel = "同じ分の短縮：";
export const separateJobLabel = "別のジョブの時間：";
export const savingsThreshold = 2;

// Match whyline test and check:dev-tools. A rename can cross their boundaries.
const isTest = (path: string) => path.endsWith(".test.ts") &&
  (path.startsWith("acceptance/") || path.startsWith("dev/") || dirname(path) === ".github/workflows");

/** GitHub の検査で動くタスクのうち、増えた、消えた、コマンドが変わったもの。手元だけで動くタスクは含まない。 */
function changedTasks(root: string, base: string, head?: string): Change[] {
  const gitOptions = { ...options, cwd: root };
  const filesIn = (commit: string) => {
    const blobs = blobsAt(gitOptions, commit, ...checkTaskFiles);
    return checkTaskFiles.map(path => blobs.has(path) ? gitOutput(["cat-file", "blob", blobs.get(path)!], gitOptions) : undefined);
  };
  const old = filesIn(base);
  const now = head ? filesIn(head)
    : checkTaskFiles.map(path => existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined);
  const before = checkTasks(old[0], old[1]), after = checkTasks(now[0], now[1]);
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(path => {
    const [old, now] = [before.get(path), after.get(path)];
    // 動かす条件が変わったら、前は動いていなかったとみなす。条件の中身は読まないので、少なく数えるよりは多く数える。
    const ran = !!old && (!now || old.when === now.when);
    return ran && old.command === now?.command ? [] : [{ path, before: ran, after: !!now, task: true }];
  });
}

/** 測る物の一覧。変わったテストと、GitHub で動くかコマンドが変わった検査。 */
export function changedChecks(root: string, base: string, head?: string): Change[] {
  const gitOptions = { ...options, cwd: root };
  const files = changedFiles(gitOptions, base, head);
  const changes: Change[] = [];
  const markers = new Set<string>();
  for (const [path, change] of files) {
    if ("unsupported" in change) {
      if (isTest(path)) throw new Error(path + " の変更を確認できません（" + change.unsupported + "）。");
      continue;
    }
    const marker = pendingMarkerId(path);
    if (marker && change.before !== change.after) markers.add(marker);
    if (isTest(path)) changes.push({ path, ...change });
  }
  // All added, deleted and edited tests are already accounted for. Look up unchanged tests once.
  if (markers.size) {
    for (const path of filesAt(gitOptions, base, "acceptance/")) {
      const req = id(path);
      if (req && markers.has(req) && isTest(path) && !files.has(path)) {
        changes.push({ path, before: true, after: true });
      }
    }
  }
  if (checkTaskFiles.some(path => files.has(path))) changes.push(...changedTasks(root, base, head));
  return changes;
}

function copyWorkingTree(root: string, cwd: string) {
  const paths = new Set([""]);
  for (let path of filesAt({ ...options, cwd: root })) {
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
  const env: NodeJS.ProcessEnv = {
    ...process.env, ...offlineGit, ...localGit, ...offlineCue, ...localMise(cwd), HOME: dir, TMPDIR: dir,
  };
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

// As in SPEC-3xr7.scaling.test.ts, the last line of times includes the processes the test waited for.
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
  const reports = run.stdout.split("\n").filter(Boolean).map(line => JSON.parse(line) as TestReport);
  const summaries = reports.filter(row => "file" in row);
  const results = reports.flatMap(row => "file" in row ? [] : row.result);
  const expected: (typeof results)[number] = pending ? "fail" : "pass";
  if (run.status !== (pending ? 1 : 0) || summaries.length !== 1 || summaries[0].file !== file ||
    !results.length || results.some(result => result !== expected)) {
    throw new Error("テストが完了しないか、結果が想定と違います（終了コード " + run.status + "）。\n" +
      (run.stderr + run.stdout).slice(-2000));
  }
  return cpuMs(run.output[3] ?? "");
}

export function taskMs(run: Run) {
  if (run.error) throw run.error;
  if (run.status !== 0) {
    throw new Error("検査が終了コード " + (run.signal ?? run.status) + " で終わりました。\n" + (run.stdout + run.stderr).slice(-2000));
  }
  return cpuMs(run.output[3] ?? "");
}

function measure(root: string, commit: string, working: boolean, changes: Change[]): Times {
  const times: Times = new Map();
  if (!changes.length) return times;
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-tests-time-"));
  const { cwd, env } = prepare(root, realpathSync(dir.path), commit, working);
  const pending = (changes.some(change => id(change.path))
    ? readCue([...ledgerFiles(join(cwd, "ledger")), "-e", "pending"], { cwd }) : {}) as Record<string, boolean>;
  const reporter = import.meta.resolve("../../../src/tools/test.ts");
  const run = (...command: string[]) => spawnSync(join(import.meta.dirname, "../../modules/external/test-time.sh"), command, {
    cwd, env, stdio: ["ignore", "pipe", "pipe", "pipe"], encoding: "utf8", maxBuffer: options.maxBuffer, timeout: 600_000,
  });
  for (const { path, task } of changes) {
    try {
      if (task) {
        times.set(path, { ms: taskMs(run(...taskCommand(path))), pending: false });
        continue;
      }
      const file = join(cwd, path);
      if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw new Error("通常のファイルではありません。");
      const result = run(process.execPath, "--test", "--test-reporter", reporter, file);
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

const increase = (rows: Timing[]) => rows.reduce((sum, { before = 0, after = 0 }) => sum + after - before, 0);

// 1 回だけの大きな揺れを、増えた分と取り違えない。先に動かす側も入れ替え、順番による差を避ける。
export function measureChanges(changes: Change[], before: () => Times, after: () => Times) {
  const rows = (old: Times, now: Times): Timing[] => changes.map(({ path, task }) => ({
    path, ...task && { task }, before: old.get(path)?.ms, after: now.get(path)?.ms, pending: now.get(path)?.pending,
  }));
  const first = rows(before(), after());
  if (increase(first) < savingsThreshold * 1000) return { rows: first };
  const now = after();
  const second = rows(before(), now);
  return {
    rows: increase(second) < increase(first) ? second : first,
    note: `差が ${savingsThreshold} CPU 秒以上だったので、前後の順を入れ替えてもう 1 回測りました（1 回目 ${signed(increase(first))}、2 回目 ${signed(increase(second))} CPU 秒）。差が小さいほうを出します。`,
  };
}

export function report(rows: Timing[]) {
  const total = increase(rows);
  const estimate = rows.some(row => row.pending);
  const lines: string[] = [];
  const details: string[] = [];
  for (const { path, before, after, pending, task } of rows) {
    const delta = (after ?? 0) - (before ?? 0);
    const name = JSON.stringify(path).slice(1, -1).replace(/[\u2028\u2029]/g, " ");
    lines.push((task ? "GitHub の検査 " : "") + name + "：" + show(before) + " → " + show(after) + "（" + signed(delta) + " CPU 秒）");
    details.push((id(path) ?? name) + " " + (pending ? "起動 回" : signed(delta)));
  }
  if (estimate) lines.push("実装待ちのテストは途中で止まった値なので、起動の回数 × 0.4 で見積もってください。");
  if (rows.length) lines.push("増えた時間の扱いは、スキル pr-writing を参照してください。");
  if (Math.min(total, increase(rows.filter(row => row.task))) >= savingsThreshold * 1000) {
    lines.push("GitHub の別のジョブで並べて動かすなら、「" + savingsLabel + "」を「" + separateJobLabel +
      "」に替え、足した検査といちばん長い検査の、GitHub での 3 回の秒数を書けます（例：" + separateJobLabel + "check:a 80・82・79 秒、check:b 103・110・99 秒）。");
  }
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
  const changes = changedChecks(root, base, to ? head : undefined);
  const lines = ["比較元のコミット：" + base,
    "比較先：" + (to ? head : "手元（HEAD " + head + "、未コミットの変更と Git が無視しない未追跡ファイルを含む）")];
  const { rows, note } = measureChanges(changes,
    () => measure(root, base, false, changes.filter(c => c.before)),
    () => measure(root, head, !to, changes.filter(c => c.after)));
  if (changes.length) lines.push(
    "各コピーで Node.js " + process.version + " と手元の node_modules を使い、テストは node --test で、GitHub の検査は mise run で、1 つずつ 1 回実行。",
    "times の CPU 秒は子プロセスを含み、コピーの準備は含みません。",
  );
  if (note) lines.push(note);
  lines.push(report(rows));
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
