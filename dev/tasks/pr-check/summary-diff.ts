import { existsSync, lstatSync, mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCue } from "../../modules/external/cue.ts";
import { changedFiles, extractArchive, gitOutput, mergeBase } from "../../modules/external/git.ts";
import { commands, compareEntries, declarations, interfaceOf, type Entries, type EntryDiff } from "./interface.ts";
import { behaviorLevel, checksLevel, decisionsLevel, interfaceLevel, map } from "./map.ts";
import { headings, lostChecks, pendingMarker, weakened, type Change } from "./weakened.ts";

// 利用者に渡す文、ひな型、ルール、共有の設定。中身の意味は機械では読めないので、変えた量だけを出す。
const delivered = ["apm/", "src/template/", "rules/", "README.md"];

/** 要件、仕様、決定などを、ID と欄ごとに分ける。 */
function nodes(dir: string): Entries {
  const ledger = join(dir, "ledger");
  const entries: Entries = new Map();
  if (!existsSync(ledger)) return entries;
  const files = readdirSync(ledger, { encoding: "utf8" }).filter(file => file.endsWith(".cue")).map(file => join("ledger", file));
  const found = readCue([...files, "-e", "nodes", "--out", "json"], { cwd: dir, maxBuffer: 32 * 1024 * 1024 }) as Record<string, Record<string, unknown>>;
  for (const [id, node] of Object.entries(found)) {
    for (const [field, value] of Object.entries(node)) entries.set(`${id} の ${field}`, typeof value === "string" ? value : JSON.stringify(value));
  }
  return entries;
}

const list = (title: string, items: string[]) => [`- ${title}：${items.length} 件`, ...items.map(item => "  - " + item)];
const entry = ({ name, text }: { name: string; text: string }) => `${name}：\`${text}\``;
const pairs = ({ added, removed, changed }: EntryDiff) => [
  ...list("なくなったもの", removed.map(entry)), ...list("増えたもの", added.map(entry)), ...list("変わったもの", changed.map(({ name }) => name)),
  ...changed.flatMap(({ name, before, after }) => ["", `${name}`, "", "```diff", "- " + before.replaceAll("\n", "\n- "), "+ " + after.replaceAll("\n", "\n+ "), "```"]),
];

// 比べられないことと「なし」を区別する。1 つが読めなくても、ほかの節は出す。
function section(title: string, body: () => string[]) {
  let text: string[];
  try {
    text = body();
  } catch (error) {
    process.exitCode = 1;
    text = [`**比べられない**：${error instanceof Error ? error.message : String(error)}`];
  }
  return [`## ${title}`, "", ...text].join("\n");
}

/** PR の前と後のファイルを取り出し、変えたファイルの中身を読む。 */
function readChanges(from: string, head: string, dir: string) {
  const before = join(dir, "before");
  const after = join(dir, "after");
  for (const [to, commit] of [[before, from], [after, head]]) {
    mkdirSync(to);
    extractArchive(commit, [], to);
  }
  const read = (dir: string, path: string) => {
    const file = join(dir, path);
    return lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, "utf8") : undefined;
  };
  const paths = changedFiles({}, from, head).keys();
  return { before, after, changes: new Map<string, Change>([...paths].map(path => [path, { before: read(before, path), after: read(after, path) }])) };
}

/** 「要点」の図が赤で並べる、できなくなった検査の名前。 */
export function lostNames(base: string, head: string): string[] {
  const from = mergeBase(base, head);
  if (!changedFiles({}, from, head).size) return [];
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-summary-"));
  const { changes } = readChanges(from, head, tmp.path);
  return Object.values(lostChecks(changes, weakened(changes))).flat().map(({ text }) => text);
}

/** 2 つのコミットを比べ、文か、「要点」の図の枠（asMap）にして返す。 */
export function summary(base: string, head: string, asMap = false): string {
  const from = mergeBase(base, head);
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-summary-"));
  const { before, after, changes } = readChanges(from, head, tmp.path);
  const numbers = gitOutput(["diff", "--no-ext-diff", "--no-renames", "--numstat", "-z", from, head, "--", ...delivered]);
  const sent = new Map(numbers.split("\0").filter(Boolean).map((line): [string, string] => {
    const [plus, minus, path] = line.split("\t");
    return [path, `${path}（+${plus} −${minus} 行）`];
  }));
  // 実装する PR は台帳の文を変えない。何を実装したかは、外した印の ID で見せる。
  const done = [...changes].flatMap(([path, change]) => change.after === undefined && pendingMarker.exec(path)?.[1] || []);
  if (asMap) return map(changes.keys(), {
    interface: () => {
      const now = commands(after);
      return interfaceLevel(compareEntries(commands(before), now), [...now.keys()], sent, changes);
    },
    behavior: () => {
      const now = declarations(after);
      return behaviorLevel(compareEntries(declarations(before), now), now.size);
    },
    checks: () => checksLevel(changes, gitOutput(["ls-tree", "-r", "-z", "--name-only", head]).split("\0").filter(Boolean), weakened(changes)),
    decisions: () => {
      const [old, now] = [nodes(before), nodes(after)];
      return decisionsLevel(compareEntries(old, now), [...old.keys()], [...now.keys()], done, changes);
    },
  });
  return [
    `比べたコミット：${from} → ${gitOutput(["rev-parse", head]).trim()}`,
    section("弱めた検査", () => {
      const found = weakened(changes);
      return Object.entries(headings).flatMap(([key, title]) => list(title, found[key as keyof typeof headings].map(({ text }) => text)));
    }),
    section("インターフェース", () => [
      ...pairs(compareEntries(interfaceOf(before), interfaceOf(after))),
      "",
      ...list("利用者に渡す文、ひな型、ルール、設定の変更", [...sent.values()]),
      "",
      "出力の形は `mise run output:diff -- <base> <head>` で比べる。",
    ]),
    section("変わった要件と決定", () => {
      const now = nodes(after);
      const texts = done.map(id => `${id}：${now.get(`${id} の statement`) ?? "台帳に文がない"}`);
      return [...list("実装待ちの印が外れた要件と仕様", texts), ...pairs(compareEntries(nodes(before), now))];
    }),
  ].join("\n\n");
}

if (import.meta.main) {
  try {
    const [base, head, option, ...extra] = process.argv.slice(2);
    if (!base || !head || extra.length || (option !== undefined && option !== "--map")) throw new Error("使い方: mise run summary:diff -- <base> <head> [--map]");
    console.log(summary(base, head, option === "--map"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
