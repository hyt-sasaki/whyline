// 差分から、弱めた可能性のある検査を探す。
import { extname, posix } from "node:path";
import { Visitor, type CallExpression, type Node } from "oxc-parser";
import { readSource, swapped } from "./source.ts";

/** 1 つのファイルの前後の中身。なければ undefined。 */
export type Change = { before?: string; after?: string };

/** 見つけた 1 件。text は一覧に出す文、path はそのファイル。kept は、消したのではなく、いまも使われる場所に移したか、題名だけを変えたもの。 */
export type Found = { text: string; path: string; kept?: boolean };
/** added は、中身を変えたファイルに増えたテスト。弱めた検査ではないので、headings に入れない。 */
export type Weakened = Record<keyof typeof headings | "added", Found[]>;
export const headings = {
  deletedFiles: "消したテストのファイル",
  deletedTests: "なくなったテスト",
  skipped: "飛ばすようにしたテスト",
  pending: "落ちても不合格にしない印（実装待ち）を足した ID",
  ignored: ".gitignore で隠したもの",
  changed: "中身を変えたテスト",
  shared: "テストの外側（準備のコード、例の一覧、import の相手）や、テストが使うファイルの変更",
  settings: "検査の設定と、検査のコードを変えたファイル",
  unread: "中のテストを読めないファイル",
};

/** どのファイルを検査とみなすか。リポジトリごとに違うので、呼ぶ側が渡す。 */
export type Places = {
  /** テストのファイル。テストが使う準備のコードと例も入れる。 */
  test: (path: string) => boolean;
  /** そのうち、テストとして動かすもの。 */
  runs: (path: string) => boolean;
  /** 検査の設定と、検査のコード。 */
  setting: (path: string) => boolean;
};

export const pendingMarker = /^ledger\/pending\/(.+)\.cue$/;
export const script = /\.[cm]?[jt]sx?$/;

type Test = { name: string; top: boolean; flags: Set<string>; lines: number; text: string; imports: Map<string, string>; odd: boolean };
type Parsed = { tests: Map<string, Test>; rest: string; imports: Map<string, string>; effects: Set<string>; odd: boolean };

// xit や fdescribe のように、頭の 1 文字で飛ばす書き方もある。
const testCall = /^(?:([xf])?(?:test|it|describe|suite)|[\w$]+\.(?:test|it|describe|suite))((?:\.\w+)*)$/;
/** 飛ばすか、落ちても不合格にしない印。 */
const marks = new Set(["skip", "todo", "only", "fixme", "skipIf", "runIf", "fail", "fails", "failing"]);
const plainOptions = new Set(["each", "for", "concurrent", "sequential", "serial", "parallel", "shuffle"]);
const testWord = /(?:^|\.)[xf]?(?:test|it|describe|suite|spec|scenario)/i;

/** test.each(表)(題名, 関数) のように、先に値を渡す呼び出しを、名前と値に分ける。 */
function calleeOf(node: CallExpression): { callee: Node; table?: Node } {
  const { callee } = node;
  if (callee.type === "CallExpression") return { callee: callee.callee, table: callee };
  if (callee.type === "TaggedTemplateExpression") return { callee: callee.tag, table: callee };
  return { callee };
}

/** オプションの印のうち、効いているもの。 */
function optionsOf(node: Node): string[] {
  if (node.type !== "ObjectExpression") return [];
  return node.properties.flatMap(property => {
    if (property.type !== "Property") return [];
    const { key, value } = property;
    const name = key.type === "Identifier" ? key.name : key.type === "Literal" ? String(key.value) : "";
    const off = (value.type === "Literal" && !value.value) || (value.type === "Identifier" && value.name === "undefined");
    return ["skip", "todo", "only"].includes(name) && !off ? [name] : [];
  });
}

function parse(path: string, source: string | undefined): Parsed {
  const tests = new Map<string, Test>();
  if (source === undefined || !script.test(path)) return { tests, imports: new Map(), effects: new Set(), rest: source ?? "", odd: false };
  const { program, imports, effects, plain, importsIn } = readSource(path, source);
  const calls: { start: number; title: number; end: number; callee: string; table?: Node; test: Test }[] = [];
  const tables = new Set<Node>();
  let odd = false;
  const open: { start: number; test: Test }[] = [];
  const text = (node: { start: number; end: number }) => source.slice(node.start, node.end);
  new Visitor({
    CallExpression: node => {
      if (tables.has(node)) return;
      const { callee: name, table } = calleeOf(node);
      if (table) tables.add(table);
      const callee = text(name).replace(/\s+/g, "");
      const inside = open.at(-1)?.test;
      const [first, ...others] = node.arguments;
      const match = testCall.exec(callee);
      const words = match?.[2].split(".").slice(1) ?? [];
      const flags = new Set([...match?.[1] ? [match[1] === "x" ? "skip" : "only"] : [], ...words.filter(word => marks.has(word))]);
      const titled = first?.type === "TemplateLiteral" || (first?.type === "Literal" && typeof first.value === "string");
      const own = /^[\w$]+\.(skip|todo|fixme|fail)$/.exec(callee);
      // 中で呼ぶ t.skip()、test.skip()、test.skip(条件, 理由) は、外側のテストを飛ばす。
      if (inside && own && !(match && titled)) {
        inside.flags.add(own[1]);
        return;
      }
      // 正規表現の .test(値) と区別する。テストは題名のあとに関数を渡す。
      if (!match || !first || (!others.length && !flags.size) || words.some(word => !marks.has(word) && !plainOptions.has(word))) {
        const body = [first, ...others].at(-1)?.type;
        const runs = body === "ArrowFunctionExpression" || body === "FunctionExpression";
        // 手順に付ける名前は、テストではない。中身は、外側のテストと一緒に比べる。
        if (words.includes("step")) return;
        // テストらしいのに読み方が分からない呼び出し。中身が変わっても、何がなくなったかは言えない。
        if (runs && ((titled && (name.type === "Identifier" || table || testWord.test(callee))) || (match && !words.length)) || (/(?:^|\.)test$/.test(callee) && first?.type === "ObjectExpression")) {
          if (open.length) open[0].test.odd = true;
          else odd = true;
        }
        return;
      }
      const title = first.type === "Literal" && typeof first.value === "string" ? first.value : text(first).replace(/\s+/g, " ");
      const full = [...inside ? [inside.name] : [], title].join(" > ");
      let key = full;
      for (let i = 2; tests.has(key); i++) key = `${full}（${i} つ目）`;
      for (const option of node.arguments) for (const flag of optionsOf(option)) flags.add(flag);
      const test = { name: key, top: open.length === 0, flags, lines: lines(text(node)), text: "", imports, odd: false };
      tests.set(key, test);
      open.push({ start: node.start, test });
      // 印は flags で比べるので、呼び出す名前から除く。
      const called = callee.replace(/^[xf](?=(?:test|it|describe|suite)\b)/, "").split(".").filter(word => !marks.has(word)).join(".");
      calls.push({ start: node.start, title: first.end, end: node.end, callee: called, table, test });
    },
    "CallExpression:exit": node => { if (open.at(-1)?.start === node.start) open.pop(); },
  }).visit(program);
  for (const { title, end, callee, table, test } of calls) {
    const body = (table ? plain(table.start, table.end).replace(/^[^(`]*/, "") : "") + plain(title, end);
    test.text = callee + body;
    test.imports = importsIn(body);
  }
  const outside: string[] = [];
  let at = 0;
  const cuts = [...program.body.filter(node => node.type === "ImportDeclaration"), ...calls.filter(call => call.test.top)];
  for (const { start, end } of cuts.sort((a, b) => a.start - b.start)) {
    outside.push(plain(at, start));
    at = end;
  }
  outside.push(plain(at, source.length));
  return { tests, imports, effects, odd, rest: outside.filter(part => !/^[\s);]*$/.test(part)).join("\n") };
}

const lines = (text: string) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** できなくなった検査の種類。 */
export const lostKinds = ["deletedFiles", "deletedTests", "skipped", "ignored"] as const;

/** できなくなった検査。「要点」の図を作る側と、書き漏らしを調べる側が、どちらもこの一覧を使う。 */
export function lostChecks(changes: Map<string, Change>, found: Weakened) {
  const lost = (key: typeof lostKinds[number]) => found[key].filter(({ kept }) => !kept);
  // 消したファイルの中のテストは、ファイルの名前だけで表す。
  const deleted = new Set(lost("deletedFiles").map(({ path }) => path));
  return {
    ...Object.fromEntries(lostKinds.map(key => [key, lost(key)])) as Record<typeof lostKinds[number], Found[]>,
    deletedTests: lost("deletedTests").filter(({ path }) => !deleted.has(path)),
    settings: found.settings.filter(({ path }) => changes.get(path)?.after === undefined),
  };
}

/** 差分から、検査を弱めた可能性のある所を並べる。弱めたかどうかは決めない。 */
export function weakened(changes: Map<string, Change>, places: Places): Weakened {
  const result = Object.fromEntries([...Object.keys(headings), "added"].map(key => [key, [] as Found[]])) as Weakened;
  const added: { path: string; test: Test }[] = [];
  const gone: { path: string; test: Test }[] = [];
  const taken = new Set<string>();
  // 動かす側は、場所のほかに、名前と拡張子でもテストを選ぶ。
  const testName = /\.(?:test|spec)\.|_test\.|^test_/;
  const stays = (from: string, to: string) => (places.runs(from) ? places.runs(to) : places.test(to)) &&
    (extname(from) === extname(to) || (script.test(from) && script.test(to))) &&
    (!testName.test(posix.basename(from)) || testName.test(posix.basename(to)));
  const files = new Map<string, { old: Parsed; now: Parsed }>();
  for (const [path, { before, after }] of changes) {
    const marker = pendingMarker.exec(path);
    if (marker && before === undefined) result.pending.push({ text: marker[1], path });
    if (places.setting(path)) result.settings.push({ text: path, path });
    if (/(?:^|\/)\.gitignore$/.test(path)) {
      const old = new Set(before?.split(/\r?\n/));
      const now = new Set(after?.split(/\r?\n/));
      const hides = [...now].filter(line => line.trim() && !/^[#!]/.test(line) && !old.has(line));
      // 「!」の行を消すと、隠さない例外がなくなる。
      const shown = [...old].filter(line => line.startsWith("!") && !now.has(line)).map(line => `消した ${line}`);
      result.ignored.push(...[...hides, ...shown].map(line => ({ text: `${line}（${path}）`, path })));
    }
    if (!places.test(path)) continue;
    if (after === undefined) {
      const same = [...changes].filter(([other, { before: was, after: now }]) => was === undefined && now === before && !taken.has(other)).map(([other]) => other);
      const kept = same.find(other => stays(path, other));
      if (kept) taken.add(kept);
      const moved = kept ?? same[0];
      result.deletedFiles.push({ text: `${path}（${moved ? `${moved} に移した` : `${lines(before ?? "")} 行`}）`, path, kept: kept !== undefined });
    }
    if (!places.runs(path)) {
      if (before !== undefined && after !== undefined) result.shared.push({ text: path, path });
      continue;
    }
    let old: Parsed;
    let now: Parsed;
    try {
      if (!script.test(path)) throw new Error(`${path}（JavaScript と TypeScript のほかは読めない）`);
      old = parse(path, before);
      now = parse(path, after);
    } catch (error) {
      // 読めないファイルが 1 つあっても、ほかのファイルは比べる。消したファイルは、名前を上で出している。
      if (after !== undefined) result.unread.push({ text: (error as Error).message, path });
      continue;
    }
    files.set(path, { old, now });
    for (const [name, test] of now.tests) {
      const was = old.tests.get(name);
      if (!was) {
        added.push({ path, test });
        continue;
      }
      compare(path, was, test);
    }
    for (const [name, test] of old.tests) if (!now.tests.has(name)) gone.push({ path, test });
    if (before === undefined || after === undefined) continue;
    outside(path, old, now, swapped(old.imports, now.imports));
  }
  // 別のファイルに移したテストと、題名だけを変えたテストを、消したテストと分ける。中身も変えたら、消して足したとみなす。
  const renames = new Map<string, string>();
  const equal = (one: Test, other: Test) => one.text === other.text && !swapped(one.imports, other.imports).length;
  // 動かないファイルに移したテストは、消したのと同じ。
  const take = (from: string, match: (test: Test) => boolean) => {
    const at = added.findIndex(({ path, test }) => stays(from, path) && match(test));
    return at < 0 ? undefined : added.splice(at, 1)[0];
  };
  const left = gone.filter(({ path, test }) => {
    const same = take(path, other => other.name === test.name && equal(test, other));
    if (!same) return true;
    skips(same.path, same.test, same.test.flags.difference(test.flags));
    if (changes.get(path)?.after === undefined && changes.get(same.path)?.before === undefined) renames.set(path, same.path);
    return false;
  });
  for (const { path, test } of left) {
    const renamed = take(path, other => equal(test, other));
    const away = added.find(({ test: other }) => equal(test, other));
    const other = added.find(({ test: { name } }) => name === test.name);
    const swaps = other ? swapped(test.imports, other.test.imports) : [];
    const note = away ? `。${away.path} に移したが、動かす名前のファイルではない`
      : other ? `。同じ題名のテストを ${other.path} に足したが、${swaps.join("、") || "中身が違う"}` : "";
    result.deletedTests.push({ text: `${path}「${test.name}」（${renamed ? `題名だけを「${renamed.test.name}」に変えた` : `${test.lines} 行${note}`}）`, path, kept: Boolean(renamed) });
    if (renamed) skips(renamed.path, renamed.test, renamed.test.flags.difference(test.flags));
  }
  for (const { path, test } of added) {
    skips(path, test, test.flags);
    unsure(path, test.name, test);
    // 中のテストは、外側のテストの名前だけで表す。
    const inside = added.some(other => other.path === path && test.name.startsWith(`${other.test.name} > `));
    if (changes.get(path)?.before !== undefined && !inside) result.added.push({ text: `${path}「${test.name}」`, path });
  }
  for (const [from, to] of renames) outside(to, files.get(from)!.old, files.get(to)!.now, []);
  // 足したファイルには、比べる前の中身がない。読めない書き方があることだけを出す。
  const movedTo = new Set(renames.values());
  for (const [path, { now }] of files) if (changes.get(path)?.before === undefined && !movedTo.has(path)) unsure(path, "", now);
  return result;

  /** テストの外側。移したテストの import は、テストごとに比べるので、swaps に入れない。 */
  function outside(path: string, old: Parsed, now: Parsed, swaps: string[]) {
    const notes = [
      ...swaps,
      ...[...now.effects.difference(old.effects)].map(from => `import "${from}" を足した`),
      ...[...old.effects.difference(now.effects)].map(from => `import "${from}" を消した`),
    ];
    if (old.rest === now.rest && !notes.length) return;
    result.shared.push({ text: path + (notes.length ? `（${notes.join("、")}）` : ""), path });
    unsure(path, "", old, now);
  }
  function compare(path: string, was: Test, test: Test) {
    skips(path, test, test.flags.difference(was.flags));
    // 中のテストを変えると外側のテストも変わるので、外側だけを数える。
    if (!test.top || was.text === test.text) return;
    result.changed.push({ text: `${path}「${test.name}」`, path });
    unsure(path, test.name, was, test);
  }
  function unsure(path: string, name: string, ...read: { odd: boolean }[]) {
    if (read.some(({ odd }) => odd)) result.unread.push({ text: `${path}${name && `「${name}」`}（読み方が分からない書き方のテストがある）`, path });
  }
  function skips(path: string, test: Test, flags: Set<string>) {
    if (flags.size) result.skipped.push({ text: `${path}「${test.name}」（${[...flags].join("、")}、${test.lines} 行）`, path });
  }
}
