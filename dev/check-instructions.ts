import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

const root = realpathSync(join(import.meta.dirname, ".."));
const config = "config/instruction-rules.json";
const marker = /<!-- (RULE-[a-z0-9]{4}) -->$/;
const workflowGuide = ".github/workflows/AGENTS.md";
const bullet = /^[-*+]\s+/;
const categories = ["安全", "正本", "道具", "進め方", "書き方"];
const unwritten = "検査をまだ書いていない";
const external = "リポジトリの外で守っている";
const whyProseValues = ["機械では決められない", unwritten, external];
type Enforcer = { kind: "check"; name: string } | { kind: "viewpoint"; path: string } | { kind: "prose" };
type Rule = { id: string; enforcer: Enforcer; line: number; unwritten: boolean };
type Location = { file: string; line: number };

function lines(file: string): string[] {
  return readFileSync(join(root, file), "utf8").split(/\r?\n/);
}

function array(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failAt(id: string, { file, line }: Location, fix: string): void {
  console.error(`${file}:${line}: ${id}: ${fix}`);
  process.exitCode = 1;
}

function verifyMetadata(value: Record<string, unknown>, enforcer: Enforcer, id: string, line: number): void {
  const where = { file: config, line };
  const { category, why_prose: reason, next, broken } = value;
  if (typeof category !== "string" || !categories.includes(category)) {
    failAt(id, where, `category を ${categories.join("・")} のいずれかにしてください。`);
  }
  if (enforcer.kind === "prose") {
    if (typeof reason !== "string" || !whyProseValues.includes(reason)) {
      failAt(id, where, `why_prose を ${whyProseValues.join("・")} のいずれかにしてください。` +
        `「${external}」は GitHub の ruleset など、リポジトリの外で違反を実際に止める仕組みがある規則だけに使ってください。`);
    }
  } else if (Object.hasOwn(value, "why_prose")) {
    failAt(id, where, "why_prose は prose の規則だけに残してください。");
  }
  if (enforcer.kind === "prose" && reason === unwritten) {
    if (typeof next !== "string" || !next.trim() || /[\r\n\u2028\u2029]/.test(next)) {
      failAt(id, where, "「検査をまだ書いていない」の規則は next に検査へ移す道筋を空欄でない1行で書いてください。");
    }
  } else if (Object.hasOwn(value, "next")) {
    failAt(id, where, "next は why_prose が「検査をまだ書いていない」の prose にだけ書いてください。");
  }
  if (!array(broken) || !broken.every((number) => typeof number === "number" && Number.isSafeInteger(number) && number > 0)) {
    failAt(id, where, "broken には Issue または PR の正の整数の番号を配列で書いてください。不明なら [] にしてください。");
  }
}

function rules(): Map<string, Rule> {
  const source = lines(config);
  const data: unknown = JSON.parse(source.join("\n"));
  if (!array(data)) throw new Error(`${config}:1: 規則を配列にしてください。`);
  const entries = new Map<string, Rule>();
  let previousLine = -1;
  for (const value of data) {
    const id = object(value) && typeof value.id === "string" ? value.id : "RULE-未指定";
    const row = source.findIndex((text, n) => n > previousLine && text.includes(JSON.stringify(id)));
    if (row >= 0) previousLine = row;
    const line = row < 0 ? 1 : row + 1;
    const e = object(value) ? value.enforcer : undefined;
    let enforcer: Enforcer | undefined;
    if (object(e)) {
      if (e.kind === "check" && typeof e.name === "string" && e.name.trim() === e.name && e.name) {
        enforcer = { kind: "check", name: e.name };
      } else if (e.kind === "viewpoint" && typeof e.path === "string" && e.path) {
        enforcer = { kind: "viewpoint", path: e.path };
      } else if (e.kind === "prose") {
        enforcer = { kind: "prose" };
      }
    }
    if (!object(value) || !/^RULE-[a-z0-9]{4}$/.test(id) || !enforcer) {
      failAt(id, { file: config, line }, "RULE- と英小文字・数字4文字の ID、および check・viewpoint・prose の守らせ方を指定してください。");
    } else if (entries.has(id)) {
      failAt(id, { file: config, line }, "一覧では同じ ID を1件だけ残してください。");
    } else {
      verifyMetadata(value, enforcer, id, line);
      entries.set(id, { id, enforcer, line, unwritten: enforcer.kind === "prose" && value.why_prose === unwritten });
    }
  }
  return entries;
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

function verifyUnwritten(entries: Map<string, Rule>): void {
  const base = baseCommit();
  // The PR that introduces the registry establishes the first baseline.
  if (!git("ls-tree", base, "--", config)) return;
  const previous = new Set<string>();
  const rows: unknown = JSON.parse(git("show", base + ":" + config));
  if (!array(rows)) throw new Error(`基点の ${config} は配列ではありません。`);
  for (const row of rows) {
    if (object(row) && object(row.enforcer) && row.enforcer.kind === "prose" && row.why_prose === unwritten) {
      if (typeof row.id !== "string") throw new Error(`基点の ${config} に ID のない規則があります。`);
      previous.add(row.id);
    }
  }
  const next = [...entries.values()].filter((rule) => rule.unwritten);
  if (next.length <= previous.size) return;
  const added = next.filter((rule) => !previous.has(rule.id));
  const first = added[0];
  failAt(added.map(({ id }) => id).join(", "), { file: config, line: first?.line ?? 1 },
    `「${unwritten}」が基点の ${previous.size} 件から ${next.length} 件に増えました。検査と一緒に入れるか、別の「${unwritten}」行を減らしてください。`);
}

function run(command: string, args: string[]): unknown {
  return JSON.parse(execFileSync(command, args, { cwd: root, encoding: "utf8", timeout: 15_000 }));
}

function checkNames(wanted: Set<string>): Set<string> {
  if (wanted.size === 0) return new Set();
  const tasks = run("mise", ["tasks", "ls", "--json", "--hidden"]);
  if (!array(tasks)) throw new Error("mise のタスク一覧を読み直してください。");
  const names = new Set<string>();
  for (const task of tasks) {
    if (object(task) && task.source === join(root, "mise.toml") && typeof task.name === "string") names.add(task.name);
  }
  if ([...wanted].every((name) => names.has(name))) return names;
  const dir = ".github/workflows";
  for (const file of readdirSync(join(root, dir)).sort()) {
    if (!/\.ya?ml$/.test(file)) continue;
    const workflow = run("cue", ["export", "--out", "json", join(dir, file)]);
    if (!object(workflow) || !object(workflow.jobs)) throw new Error(`${dir}/${file}: jobs を確認してください。`);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      names.add(object(job) && typeof job.name === "string" ? job.name : id);
    }
  }
  return names;
}

function viewpointExists(path: string): boolean {
  if (isAbsolute(path) || path.split("/").includes("..")) return false;
  const local = join(root, path);
  if (!lstatSync(local, { throwIfNoEntry: false })?.isFile()) return false;
  return !relative(root, realpathSync(local)).startsWith("../");
}

function verify(): void {
  const entries = rules();
  const seen = new Map<string, Location>();
  const wanted = new Set([...entries.values()].flatMap(({ enforcer: e }) => e.kind === "check" ? [e.name] : []));
  const names = checkNames(wanted);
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
      const rule = entries.get(id);
      if (!rule) {
        failAt(id, where, `この行を消すか、${config} に ID と守らせ方を登録してください。`);
        continue;
      }
      const e = rule.enforcer;
      if (e.kind === "check") {
        const prose = text.replace(marker, "").replace(bullet, "").trimEnd();
        const ending = "は `" + e.name + "` が守らせる。";
        const label = prose.endsWith(ending) ? prose.slice(0, -ending.length) : "";
        const next = source[i + 1] ?? "";
        const firstNonblank = source.slice(i + 1).find((line) => line.trim()) ?? "";
        const continued = /^\s/.test(firstNonblank) ||
          (next.trim() !== "" && !bullet.test(next) && !next.startsWith("#"));
        if (!label.trim() || /[。！？]/.test(label) || continued) {
          failAt(id, where, "この行を消すか、`" + e.name + "` を名指しする1行の案内「〜" + ending + "」にし、続きの行を消してください。");
        }
        if (!names.has(e.name)) failAt(id, where, "mise.toml のタスク名か workflow の job 名を確かめ、一覧の `" + e.name + "` を直してください。");
      } else if (e.kind === "viewpoint" && !viewpointExists(e.path)) {
        failAt(id, where, `${e.path} がありません。一覧を実在するレビュー観点のファイルへ向けてください。`);
      }
    }
  }
  for (const rule of entries.values()) {
    if (!seen.has(rule.id)) {
      failAt(rule.id, { file: config, line: rule.line }, "指示ファイルに ID の付いた行を置くか、一覧から ID を除いてください。");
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
