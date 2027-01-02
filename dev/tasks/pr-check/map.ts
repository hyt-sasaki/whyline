import { escape } from "../../modules/github/markup.ts";
import type { EntryDiff } from "./interface.ts";
import { levels, type LevelKey } from "./levels.ts";
import { checkFile, headings, lostChecks, lostKinds, testFile, type Change, type Found, type Weakened } from "./weakened.ts";

const sides = { gone: "なくなる", changed: "変わる", added: "増える" };
type Side = keyof typeof sides;
type Group = { title: string; names: string[] };
/** 1 段の中身。文字列は、囲まずに出す 1 行。shown は、この段に出したファイルで、残りは図の最後に並べる。 */
type Level = { unchanged: string } | { columns: Record<Side, (Group | string)[]>; shown: string[] };

const group = (title: string, names: string[]): Group[] => names.length ? [{ title, names }] : [];
const level = (unchanged: string, columns: Record<Side, (Group | string)[]>, shown: string[]): Level =>
  Object.values(columns).some(groups => groups.some(found => typeof found !== "string")) ? { columns, shown } : { unchanged };

function column(side: Side, found: (Group | string)[]) {
  const items = (found.length ? found : ["なし"]).map(item => typeof item === "string" ? `<p class="none">${item}</p>`
    // 掲載の検査は「なくなる」の名前を 1 つずつ照らすので、名前ごとに要素を分ける。
    : `<div class="item ${side}"><b>${item.title}：${item.names.length} 件</b><small>${item.names.map(name => `<span>${escape(name)}</span>`).join("")}</small></div>`);
  return `<div class="column"><span class="side ${side}">${sides[side]}</span>${items.join("\n")}</div>`;
}

const texts = (found: Found[]) => found.map(({ text }) => text);

export function checksLevel(changes: Map<string, Change>, all: string[], found: Weakened): Level {
  const { removed, ...lost } = lostChecks(changes, found);
  const gone = lostKinds.flatMap(key => group(headings[key], texts(lost[key])));
  const added = [...changes].filter(([, { before }]) => before === undefined).map(([path]) => path);
  const settings = found.settings.filter(({ path }) => changes.get(path)?.after !== undefined);
  const paths = [...new Set([...all, ...changes.keys()])];
  return level(`テストのファイル ${paths.filter(testFile).length}、検査の設定とコード ${paths.filter(checkFile).length}`, {
    gone: [...gone.length ? gone : ["消した・飛ばした・隠したテスト：なし"], ...group("消した検査の設定とコード", texts(removed))],
    changed: [
      ...group("移したファイル、題名だけを変えたテスト", lostKinds.flatMap(key => texts(found[key].filter(({ kept }) => kept)))),
      ...group(headings.changed, texts(found.changed)),
      ...group(headings.shared, texts(found.shared)),
      ...group(headings.pending, texts(found.pending)),
      ...group("変えた検査の設定とコード", texts(settings).filter(path => !added.includes(path))),
    ],
    added: [
      ...group("足したテストのファイル", added.filter(testFile)),
      ...group("前からあるファイルに足したテスト", texts(found.added)),
      ...group("足した検査の設定とコード", texts(settings).filter(path => added.includes(path))),
    ],
  }, [...Object.values(found).flat().map(({ path }) => path), ...added.filter(testFile)]);
}

const named = (entries: { name: string }[]) => entries.map(({ name }) => name);

/** delivered は、利用者に渡すファイルと、変えた行数を添えた文。 */
export function interfaceLevel(diff: EntryDiff, keys: string[], delivered: Map<string, string>, changes: Map<string, Change>): Level {
  const commands = keys.filter(key => key.startsWith("コマンド ")).length;
  const files = (test: (change: Change) => boolean) => [...delivered].filter(([path]) => test(changes.get(path)!)).map(([, text]) => text);
  const title = "利用者に渡す文、ひな型、ルール、設定";
  return level(`コマンド ${commands}、タスクと設定の項目 ${keys.length - commands}`, {
    gone: [...group("コマンド、タスク、設定の項目", named(diff.removed)), ...group(title, files(({ after }) => after === undefined))],
    changed: [...group("コマンド、タスク、設定の項目", named(diff.changed)), ...group(title, files(({ before, after }) => before !== undefined && after !== undefined))],
    added: [...group("コマンド、タスク、設定の項目", named(diff.added)), ...group(title, files(({ before }) => before === undefined))],
  }, [...delivered.keys()]);
}

/** 何が変わるかは差分を読んで描くので、関数と型の数だけを出す。 */
export function behaviorLevel(diff: EntryDiff, total: number): Level {
  const count = (entries: { name: string }[]) => entries.length ? [`src/ の関数と型：${entries.length} 件`] : [];
  const names = named([...diff.removed, ...diff.changed, ...diff.added]);
  if (!names.length) return { unchanged: `関数と型 ${total}` };
  return { columns: { gone: count(diff.removed), changed: count(diff.changed), added: count(diff.added) }, shown: names.map(name => name.split(" の ")[0]) };
}

/** keys は「ID の 欄」の形。done は、実装待ちの印が外れた ID。 */
export function decisionsLevel(diff: EntryDiff, before: string[], after: string[], done: string[], changes: Map<string, Change>): Level {
  const ids = (keys: string[]) => new Set(keys.map(key => key.split(" の ")[0]));
  const [old, now] = [ids(before), ids(after)];
  const changed = ids(named([...diff.added, ...diff.removed, ...diff.changed]));
  const files = [...changes].filter(([path, change]) => /^ledger\/[^/]+\.cue$/.test(path) && [...changed].some(id => `${change.before}\n${change.after}`.includes(id)));
  return level(`${now.size} 件`, {
    gone: group("消したもの", [...old.difference(now)]),
    changed: [...group("変えたもの", [...changed].filter(id => old.has(id) && now.has(id))), ...group("実装待ちの印が外れたもの", done)],
    added: group("足したもの", [...now.difference(old)]),
  }, [...files.map(([path]) => path), ...done.map(id => `ledger/pending/${id}.cue`)]);
}

/** 「要点」の図の枠。見た目は issue-pr-artifacts スキルのサンプルの CSS が決める。 */
export function map(changed: Iterable<string>, readers: Record<LevelKey, () => Level>): string {
  const shown = new Set<string>();
  const rows = (Object.keys(levels) as LevelKey[]).map(key => {
    const { name, note } = levels[key];
    let mark = " touched";
    let body: string;
    try {
      const found = readers[key]();
      if ("unchanged" in found) [mark, body] = ["", `変わらない（${found.unchanged}）`];
      else {
        body = `<div class="columns">\n${(Object.keys(sides) as Side[]).map(side => column(side, found.columns[side])).join("\n")}\n</div>`;
        for (const path of found.shown) shown.add(path);
      }
    } catch (error) {
      // 読めない段は「比べられない」と出し、ほかの段は出す。
      process.exitCode = 1;
      body = `<b class="red">比べられない</b>：${escape(error instanceof Error ? error.message : String(error))}`;
    }
    return `<div class="level${mark}"><b>${name}</b>${mark && `<small>${note}</small>`}<div>${body}</div></div>`;
  });
  const rest = [...changed].filter(path => !shown.has(path)).map(escape);
  return [
    '<div class="map">',
    `<div class="heads">${Object.entries(sides).map(([side, name]) => `<b class="${side}">${name}</b>`).join("")}</div>`,
    ...rows,
    `<p class="rest">変更したのに、この図にないファイル：${rest.length}${rest.length > 0 ? `（${rest.join("、")}）` : ""}</p>`,
    "</div>",
  ].join("\n");
}
