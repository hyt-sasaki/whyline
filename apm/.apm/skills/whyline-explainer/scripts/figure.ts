import type { EntryDiff } from "./entries.ts";
import { levels, type LevelKey } from "./levels.ts";
import { headings, lostChecks, lostKinds, pendingMarker, type Change, type Found, type Places, type Weakened } from "./weakened.ts";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const sides = { gone: "なくなる", changed: "変わる", added: "増える" };
type Side = keyof typeof sides;
type Group = { title: string; names: string[] };
/** 3 列の中身。文字列は、囲まずに出す 1 行。 */
type Columns = Record<Side, (Group | string)[]>;
/** 1 段の中身。shown は、この段に出したファイルで、残りは図の最後に並べる。unread は比べられなかったもので、1 つでもあれば「なし」とも「変わらない」とも書かない。 */
export type Level = { line: string } | { columns: Columns; shown: string[]; unread: string[] };

export const group = (title: string, names: string[]): Group[] => names.length ? [{ title, names }] : [];
/** 名前が 1 つもなければ、変わらない段にする。 */
export const level = (total: string, columns: Columns, shown: string[], unread: string[]): Level =>
  unread.length || Object.values(columns).some(groups => groups.some(found => typeof found !== "string")) ? { columns, shown, unread } : { line: `変わらない（${total}）` };

function draw({ gone, changed, added }: Columns, unread: string[]) {
  const columns: Columns = { gone, added, changed: [...changed, ...group("比べられないもの（差分で確かめる）", unread)] };
  const column = (side: Side) => {
    const found = columns[side].length ? columns[side] : [unread.length ? "比べられた分では、なし" : "なし"];
    const items = found.map(item => typeof item === "string" ? `<p class="none">${item}</p>`
      : `<div class="item ${side}"><b>${item.title}：${item.names.length} 件</b><small>${item.names.map(name => `<span>${escape(name)}</span>`).join("")}</small></div>`);
    return `<div class="column"><span class="side ${side}">${sides[side]}</span>${items.join("\n")}</div>`;
  };
  return ['<div class="columns">', ...(Object.keys(sides) as Side[]).map(column), "</div>"].join("\n");
}

const texts = (found: Found[]) => found.map(({ text }) => text);

/** all は、変更後のコミットにあるファイル。 */
export function checksLevel(changes: Map<string, Change>, all: string[], found: Weakened, places: Places): Level {
  const paths = [...new Set([...all, ...changes.keys()])];
  const tests = paths.filter(places.test);
  const added = (path: string) => changes.get(path)?.before === undefined;
  const removed = (path: string) => changes.get(path)?.after === undefined;
  const lost = lostChecks(changes, found);
  const gone = lostKinds.flatMap(key => group(headings[key], texts(lost[key])));
  const unread = texts(found.unread);
  const settings = found.settings.map(({ path }) => path);
  const columns: Columns = {
    gone: [
      // 0 件と書くと、テストが変わっていないと読まれる。
      ...!tests.length ? ['<b class="red">テストを見つけられない</b>。テストの場所を --tests で渡して、作り直す'] : [],
      ...gone, ...tests.length && !gone.length && !unread.length ? ["消した・飛ばした・隠したテスト：なし"] : [],
      ...group("消した検査の設定とコード", texts(lost.settings)),
    ],
    changed: [
      ...group("移したファイル、題名だけを変えたテスト", lostKinds.flatMap(key => texts(found[key].filter(({ kept }) => kept)))),
      ...group(headings.changed, texts(found.changed)),
      ...group(headings.shared, texts(found.shared)),
      ...group(headings.pending, texts(found.pending)),
      ...group("変えた検査の設定とコード", settings.filter(path => !added(path) && !removed(path))),
    ],
    added: [
      ...group("足したテストのファイル", tests.filter(path => changes.has(path) && added(path))),
      ...group("前からあるファイルに足したテスト", texts(found.added)),
      ...group("足した検査の設定とコード", settings.filter(added)),
    ],
  };
  const shown = [...Object.values(found).flat().map(({ path }) => path), ...tests.filter(added)];
  if (!tests.length) return { columns, shown, unread };
  return level(`テストのファイル ${tests.length}、検査の設定とコード ${paths.filter(places.setting).length}`, columns, shown, unread);
}

export const named = (entries: { name: string }[]) => entries.map(({ name }) => name);

/** keys は「ID の 欄」の形。done は、実装待ちの印が外れた ID。 */
export function decisionsLevel(diff: EntryDiff, before: string[], after: string[], done: string[], changes: Map<string, Change>): Level {
  // ほかの場所の要件は読まない。
  const unread = [...changes.keys()].filter(path => /^ledger\/.+\/.+\.cue$/.test(path) && !pendingMarker.test(path));
  const ids = (keys: string[]) => new Set(keys.map(key => key.split(" の ")[0]));
  const [old, now] = [ids(before), ids(after)];
  const changed = ids(named([...diff.added, ...diff.removed, ...diff.changed]));
  const files = [...changes].filter(([path, change]) => /^ledger\/[^/]+\.cue$/.test(path) && [...changed].some(id => `${change.before}\n${change.after}`.includes(id)));
  return level(`${now.size} 件`, {
    gone: group("消したもの", [...old.difference(now)]),
    changed: [...group("変えたもの", [...changed].filter(id => old.has(id) && now.has(id))), ...group("実装待ちの印が外れたもの", done)],
    added: group("足したもの", [...now.difference(old)]),
  }, [...files.map(([path]) => path), ...done.map(id => `ledger/pending/${id}.cue`), ...unread], unread);
}

/** 差分を読んで書く段。 */
const write = (): Level => ({ columns: { gone: ["（書く）"], changed: ["（差分を読んで、3 列を書く。変わらなければ、灰色の 1 行にする）"], added: ["（書く）"] }, shown: [], unread: [] });

/** 「要点」の図の枠の HTML。渡さない段は、書く所だと示す。見た目はサンプルの CSS が決める。読めない段は「比べられない」とし、その理由を、比べられなかったものの名前と一緒に unread に入れる。 */
export function figure(changed: Iterable<string>, readers: Partial<Record<LevelKey, () => Level>>): { html: string; unread: string[] } {
  const unread: string[] = [];
  const shown = new Set<string>();
  const rows = (Object.keys(levels) as LevelKey[]).map(key => {
    const { name, note } = levels[key];
    let mark = " touched";
    let text: string;
    try {
      const found = (readers[key] ?? write)();
      if ("line" in found) [mark, text] = ["", found.line];
      else {
        text = draw(found.columns, found.unread);
        unread.push(...found.unread.map(path => `${name}: ${path}`));
        for (const path of found.shown) shown.add(path);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      unread.push(`${name}: ${reason}`);
      text = `<b class="red">比べられない</b>：${escape(reason)}`;
    }
    return `<div class="level${mark}"><b>${name}</b>${mark && `<small>${note}</small>`}<div>${text}</div></div>`;
  });
  const rest = [...changed].filter(path => !shown.has(path)).map(escape);
  return { unread, html: [
    '<div class="map">',
    `<div class="heads">${Object.entries(sides).map(([side, name]) => `<b class="${side}">${name}</b>`).join("")}</div>`,
    ...rows,
    `<p class="rest">変更したのに、この図にないファイル：${rest.length}${rest.length > 0 ? `（${rest.join("、")}）` : ""}</p>`,
    "</div>",
  ].join("\n") };
}
