import { escape } from "../../modules/github/markup.ts";
import type { EntryDiff } from "./interface.ts";
import { levelNames } from "./levels.ts";
import { checkFile, headings, testFile, type Change, type Found, type Weakened } from "./weakened.ts";

/** 消した、飛ばした、隠した検査。「要点」の図で、名前を省かずに赤で並べる。 */
const lost = ["deletedFiles", "deletedTests", "skipped", "ignored"] as const;

type Kind = "gone" | "new" | "";
type Level = { body: string[]; touched?: boolean; hurt?: boolean };

const names = (items: string[], kind: Kind = "") =>
  `<div class="names">${items.map(item => `<span${kind && ` class="${kind}"`}>${escape(item)}</span>`).join("")}</div>`;
const row = (title: string, items: string[], kind: Kind = "") => items.length ? [`<p>${title}：${items.length} 件</p>`, names(items, kind)] : [];
const unchanged = (total: string): Level => ({ body: [`変わらない（${total}）`] });

/** 4 段のうちの 1 段。読めなければ「比べられない」と出し、ほかの段は出す。 */
function level(name: string, read: () => Level) {
  let found: Level;
  try {
    found = read();
  } catch (error) {
    process.exitCode = 1;
    found = { body: [`<b class="red">比べられない</b>：${escape(error instanceof Error ? error.message : String(error))}`], touched: true, hurt: true };
  }
  const mark = found.touched ? found.hurt ? " touched hurt" : " touched" : "";
  return `<div class="level${mark}"><b>${name}</b><div>${found.body.join("\n")}</div></div>`;
}

const texts = (found: Found[]) => found.map(({ text }) => text);

/** 1 ファイルを 1 マスにして、変えたものに色を付ける。 */
function cells(label: string, paths: string[], changes: Map<string, Change>, red: Set<string>) {
  const count = (test: (change: Change) => boolean) => paths.filter(path => changes.has(path) && test(changes.get(path)!)).length;
  const parts = [
    ["消したのは", count(({ after }) => after === undefined)],
    ["足したのは", count(({ before }) => before === undefined)],
    ["中身を変えたのは", count(({ before, after }) => before !== undefined && after !== undefined)],
  ].filter(([, n]) => n).map(([verb, n]) => `${verb} ${n}`);
  const mark = (path: string) => red.has(path) ? '<i class="gone"></i>' : changes.has(path) ? '<i class="pr"></i>' : "<i></i>";
  return [
    `<p>${label}${paths.length}。うち、${parts.join("、") || "変えたものはない"}</p>`,
    ...parts.length ? [`<div class="cells">${paths.map(mark).join("")}</div>`] : [],
  ];
}

export function checksLevel(changes: Map<string, Change>, all: string[], found: Weakened): Level {
  const paths = [...new Set([...all, ...changes.keys()])].sort();
  const tests = paths.filter(testFile);
  const settings = paths.filter(checkFile);
  const red = Object.fromEntries(lost.map(key => [key, found[key].filter(({ kept }) => !kept)]));
  // 消したファイルの中のテストは、ファイルの名前だけで表す。
  const deleted = new Set(red.deletedFiles.map(({ path }) => path));
  red.deletedTests = red.deletedTests.filter(({ path }) => !deleted.has(path));
  const removed = settings.filter(path => changes.has(path) && changes.get(path)?.after === undefined);
  const redFiles = new Set([...removed, ...lost.flatMap(key => red[key].map(({ path }) => path))]);
  const hurt = redFiles.size > 0 || red.ignored.length > 0;
  const moved = lost.flatMap(key => found[key].filter(({ kept }) => kept));
  const added = tests.filter(path => changes.has(path) && changes.get(path)?.before === undefined);
  const touched = hurt || [...tests, ...settings].some(path => changes.has(path)) || found.pending.length > 0;
  if (!touched) return unchanged(`テストのファイル ${tests.length}、検査の設定とコード ${settings.length}`);
  return { touched, hurt, body: [
    ...cells("テストのファイル（テストが使うものも含む）は ", tests, changes, redFiles),
    ...hurt ? lost.flatMap(key => row(headings[key], texts(red[key]), "gone")) : ["<p>消した、飛ばした、隠したものはない</p>"],
    ...row("移したファイル、題名だけを変えたテスト", texts(moved)),
    ...row(headings.changed, texts(found.changed)),
    ...row(headings.shared, texts(found.shared)),
    ...row("足したテストのファイル", added, "new"),
    ...row(headings.pending, texts(found.pending)),
    ...cells("検査の設定とコードは ", settings, changes, redFiles),
    ...row("消したもの", removed, "gone"),
    ...row("変えたもの", texts(found.settings).filter(path => !removed.includes(path))),
  ] };
}

const named = (entries: { name: string }[]) => entries.map(({ name }) => name);

export function interfaceLevel(diff: EntryDiff, keys: string[], delivered: string[]): Level {
  const commands = keys.filter(key => key.startsWith("コマンド ")).length;
  const functions = keys.filter(key => key.startsWith("src/")).length;
  const total = `コマンド ${commands}、関数と型 ${functions}、タスクと設定の項目 ${keys.length - commands - functions}`;
  const body = [
    ...row("なくなったもの", named(diff.removed), "gone"),
    ...row("増えたもの", named(diff.added), "new"),
    ...row("変わったもの", named(diff.changed)),
    ...row("利用者に渡す文、ひな型、ルール、設定の変更", delivered),
  ];
  return body.length ? { body: [`<p>${total}</p>`, ...body], touched: true, hurt: diff.removed.length > 0 } : unchanged(total);
}

/** keys は「ID の 欄」の形。done は、実装待ちの印が外れた ID。 */
export function decisionsLevel(diff: EntryDiff, before: string[], after: string[], done: string[]): Level {
  const ids = (keys: string[]) => new Set(keys.map(key => key.split(" の ")[0]));
  const [old, now] = [ids(before), ids(after)];
  const changed = ids(named([...diff.added, ...diff.removed, ...diff.changed]));
  const gone = [...old.difference(now)];
  const body = [
    ...row("消したもの", gone, "gone"),
    ...row("足したもの", [...now.difference(old)], "new"),
    ...row("変えたもの", [...changed].filter(id => old.has(id) && now.has(id))),
    ...row("実装待ちの印が外れたもの", done, "new"),
  ];
  return body.length ? { body: [`<p>${now.size} 件</p>`, ...body], touched: true, hurt: gone.length > 0 } : unchanged(`${now.size} 件`);
}

const user = '<div class="user"><svg viewBox="0 0 34 46" aria-hidden="true"><g fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round"><circle cx="17" cy="9" r="7"/><path d="M4 44V31a13 11 0 0 1 26 0v13"/></g></svg><span>利用者が触れるのは、いちばん上の段</span></div>';

/** 「要点」の図の枠。見た目は issue-pr-artifacts スキルのサンプルの CSS が決める。 */
export function map(levels: { interface: () => Level; checks: () => Level; decisions: () => Level }): string {
  const [interfaceName, behavior, checks, decisions] = levelNames;
  return [
    user,
    '<div class="map">',
    level(interfaceName, levels.interface),
    level(behavior, () => ({ body: ["<!-- 差分からは分からないので、自分で描く。変わらなければ「変わらない」と書く -->"] })),
    level(checks, levels.checks),
    level(decisions, levels.decisions),
    "</div>",
  ].join("\n");
}
