import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

const root = realpathSync(join(import.meta.dirname, ".."));
const config = "config/instruction-rules.cue";
const legacyConfig = "config/instruction-rules.json";
const marker = /<!-- (RULE-[a-z0-9]{4}) -->$/;
const workflowGuide = ".github/workflows/AGENTS.md";
const bullet = /^[-*+]\s+/;
const unwritten = "検査をまだ書いていない";
type Rule = { why_prose: string };
type Rules = Record<string, Rule>;
type Location = { file: string; line: number };

function lines(file: string): string[] {
  return readFileSync(join(root, file), "utf8").split(/\r?\n/);
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failAt(id: string, { file, line }: Location, fix: string): void {
  console.error(`${file}:${line}: ${id}: ${fix}`);
  process.exitCode = 1;
}

function ruleLocation(id: string): Location {
  const row = lines(config).findIndex((text) => text.includes(JSON.stringify(id)));
  return { file: config, line: row < 0 ? 1 : row + 1 };
}

function rules(base?: string): Rules | undefined {
  if (base && !git("ls-tree", base, "--", config)) {
    // 移行する PR の基点には、まだ JSON の一覧がある。
    if (!git("ls-tree", base, "--", legacyConfig)) return;
    const rows: (Rule & { id: string })[] = JSON.parse(git("show", base + ":" + legacyConfig));
    return Object.fromEntries(rows.map((row) => [row.id, row]));
  }

  const result = spawnSync("cue", ["export", ...(base ? ["cue:", "-"] : [config]), "-e", "rules"], {
    input: base ? git("show", base + ":" + config) : undefined,
    cwd: root, encoding: "utf8", timeout: 15_000,
  });
  if (result.error) throw result.error;
  if (result.status === 0) return JSON.parse(result.stdout);
  if (base || result.status !== 1 || !result.stderr.trim()) {
    throw new Error(`${base ? "基点の " : ""}${config}: cue export: ${result.signal ?? result.status} ${result.stderr.trim()}`);
  }
  console.error(result.stderr.trim());
  console.error(`${config}: #Rules にない欄は削除してください。同じ ID の内容が異なる場合は1件だけ残してください。`);
  process.exitCode = 1;
}

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 15_000 }).trim();
}

function baseCommit(): string {
  if (process.env.GITHUB_EVENT_NAME === "pull_request") {
    const path = process.env.GITHUB_EVENT_PATH;
    if (!path) throw new Error("PR イベントを読めません。");
    const event: unknown = JSON.parse(readFileSync(path, "utf8"));
    const base = object(event) && object(event.pull_request) && event.pull_request.base;
    const sha = object(base) ? base.sha : undefined;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("PR の基点の SHA がありません。");
    return git("rev-parse", "--verify", sha + "^{commit}");
  }
  const remote = git("for-each-ref", "--format=%(refname)", "refs/remotes/origin/main");
  return git("merge-base", "HEAD", remote || "refs/heads/main");
}

function unwrittenIds(entries: Rules): string[] {
  return Object.keys(entries).filter((id) => entries[id].why_prose === unwritten);
}

function verifyUnwritten(entries: Rules): void {
  const before = rules(baseCommit());
  if (!before) return;
  const previous = new Set(unwrittenIds(before));
  const next = unwrittenIds(entries);
  if (next.length <= previous.size) return;
  const added = next.filter((id) => !previous.has(id));
  failAt(added.join(", "), ruleLocation(added[0]),
    `「${unwritten}」が基点の ${previous.size} 件から ${next.length} 件に増えました。検査と一緒に入れるか、別の「${unwritten}」行を減らしてください。`);
}

function verify(): void {
  const entries = rules();
  if (!entries) return;
  const seen = new Map<string, Location>();
  const files = ["AGENTS.md", "ledger/AGENTS.md"];
  if (lstatSync(join(root, workflowGuide), { throwIfNoEntry: false })?.isFile()) files.push(workflowGuide);
  for (const file of files) {
    const source = lines(file);
    // ledger/AGENTS.md は見出しを置かず、先頭の箇条が規則になっている。
    let managed = file === "ledger/AGENTS.md";
    let artifacts = false;
    for (const [i, text] of source.entries()) {
      if (file === "AGENTS.md") {
        if (text.startsWith("#")) {
          managed = text === "## 必ず守ること";
          artifacts = text === "## Issue と PR の Artifacts";
        }
        if (text.startsWith("どの単位も Issue の終わりの条件")) managed = true;
      }
      const workflowMarker = file === workflowGuide && text.startsWith("| ")
        ? marker.exec(text.split("|")[1]?.trimEnd() ?? "")?.[1]
        : undefined;
      const id = workflowMarker ?? marker.exec(text)?.[1];
      if (!workflowMarker && (!(managed || ((artifacts || file === workflowGuide) && id)) || !bullet.test(text))) continue;
      const where = { file, line: i + 1 };
      if (!id) {
        failAt("RULE-未指定", where, "この行を消すか、一覧に登録して末尾に <!-- RULE-xxxx --> を付けてください。");
        continue;
      }
      const first = seen.get(id);
      if (first) failAt(id, where, `${first.file}:${first.line} と重複しています。規則の行を1か所だけ残してください。`);
      seen.set(id, where);
      if (!Object.hasOwn(entries, id)) {
        failAt(id, where, `この行を消すか、${config} の rules に ID をキーにして規則を登録してください。`);
      }
    }
  }
  for (const id of Object.keys(entries)) {
    if (!seen.has(id)) {
      failAt(id, ruleLocation(id), "指示ファイルに ID の付いた行を置くか、一覧から ID を除いてください。");
    }
  }
  if (!process.exitCode) verifyUnwritten(entries);
  if (!process.exitCode) console.log(`指示ファイルの照合: ${seen.size} 件、違反 0 件`);
}

try {
  verify();
} catch (error) {
  console.error("指示ファイルを照合できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
