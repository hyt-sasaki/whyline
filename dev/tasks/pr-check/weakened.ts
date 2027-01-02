import { visit } from "../../modules/external/script-ast.ts";
import { matchesPrefix } from "../../../src/kernel/paths.ts";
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
};

// mise.toml と whyline test が動かす場所。画面のテストなど、手で動かすものも入れる。
const runs = /^(?:acceptance|dev|fixtures|\.github\/workflows)\/(?:.*\/)?[^/]*(?:\.(?:test|browser)|-time)\.ts$/;
const testSide = /^(?:acceptance|test-support|fixtures|scenarios|dev\/kit-tests)\/|\.(?:test|browser)\.ts$|fixture|\/fake-|\/sandbox\.ts$/;
// 末尾が / なら配下も含む。名前を変えると一覧に出なくなるので、どれも今あることをテストで確かめる。
export const settingPaths = [
  "rules/", "policy/", "config/", "apm/config/", ".github/", ".codex/", ".claude/settings.json", "ledger/paths.cue", "ledger/schema.cue",
  "mise.toml", "mise.lock", "hk.pkl", "oxlint.config.ts", "oxlint-suppressions.json", ".dependency-cruiser.ts", "tsconfig.json", "package.json",
];
const settings = { test: (path: string) => path === ".gitattributes" || settingPaths.some(prefix => matchesPrefix(path, prefix)) };
// dev/ は、合否を決めるコードと見分けられないものを全部載せる。除くのは、合否に関わらない表示と集計だけ。
// 自動マージの判断は dev/modules/ にあるので、ページのコードはすべて除ける。
export const display = /^dev\/tasks\/(?:dashboard\/|weekly\/weekly-priority\.ts$)|\.md$/;
const checkCode = (path: string) => path.startsWith("dev/") && !display.test(path) && !testSide.test(path);
export const testFile = (path: string) => testSide.test(path);
export const checkFile = (path: string) => settings.test(path) || checkCode(path);
export const pendingMarker = /^ledger\/pending\/(.+)\.cue$/;
const script = /\.[cm]?[jt]s$/;

type Test = { name: string; top: boolean; flags: Set<string>; lines: number; text: string; imports: Map<string, string> };
type Parsed = { tests: Map<string, Test>; rest: string; imports: Map<string, string>; effects: Set<string> };

const testCall = /^(?:(?:test|it|describe|suite)|[\w$]+\.(?:test|it|describe|suite))(?:\.(skip|todo|only))?$/;
const flagOption = /\b(skip|todo|only)\b\s*(?::\s*(?!false\b)|[,}])/g;

function parse(path: string, source: string | undefined): Parsed {
  const tests = new Map<string, Test>();
  if (source === undefined || !script.test(path)) return { tests, imports: new Map(), effects: new Set(), rest: source ?? "" };
  const { ast, imports, effects, plain, importsIn } = readSource(path, source);
  const calls: { start: number; title: number; end: number; test: Test }[] = [];
  const open: { start: number; test: Test }[] = [];
  const text = (node: { start: number; end: number }) => source.slice(node.start, node.end);
  visit(ast, {
    CallExpression: node => {
      const callee = text(node.callee);
      const inside = open.at(-1)?.test;
      const own = /^[\w$]+\.(skip|todo)$/.exec(callee);
      if (inside && own && !/^(?:test|it|describe|suite)\./.test(callee)) inside.flags.add(own[1]);
      const match = testCall.exec(callee);
      const [first] = node.arguments;
      // 正規表現の .test(値) と区別する。テストは題名のあとに関数を渡す。
      if (!match || !first || (node.arguments.length < 2 && !match[1])) return;
      const title = first.type === "Literal" && typeof first.value === "string" ? first.value : text(first).replace(/\s+/g, " ");
      const name = [...inside ? [inside.name] : [], title].join(" > ");
      let key = name;
      for (let i = 2; tests.has(key); i++) key = `${name}（${i} つ目）`;
      const flags = new Set(match[1] ? [match[1]] : []);
      for (const option of node.arguments) {
        if (option.type === "ObjectExpression") for (const [, flag] of text(option).matchAll(flagOption)) flags.add(flag);
      }
      const test = { name: key, top: open.length === 0, flags, lines: lines(text(node)), text: "", imports };
      tests.set(key, test);
      open.push({ start: node.start, test });
      calls.push({ start: node.start, title: first.end, end: node.end, test });
    },
    "CallExpression:exit": node => { if (open.at(-1)?.start === node.start) open.pop(); },
  });
  for (const { title, end, test } of calls) {
    test.text = plain(title, end);
    test.imports = importsIn(test.text);
  }
  const outside: string[] = [];
  let at = 0;
  const cuts = [...ast.program.body.filter(node => node.type === "ImportDeclaration"), ...calls.filter(call => call.test.top)];
  for (const { start, end } of cuts.sort((a, b) => a.start - b.start)) {
    outside.push(plain(at, start));
    at = end;
  }
  outside.push(plain(at, source.length));
  return { tests, imports, effects, rest: outside.filter(part => !/^[\s);]*$/.test(part)).join("\n") };
}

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
    removed: [...changes].filter(([path, { after }]) => after === undefined && checkFile(path)).map(([path]): Found => ({ text: path, path })),
  };
}

const lines = (text: string) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** 差分から、検査を弱めた可能性のある所を並べる。弱めたかどうかは決めない。 */
export function weakened(changes: Map<string, Change>): Weakened {
  const result = Object.fromEntries([...Object.keys(headings), "added"].map(key => [key, [] as Found[]])) as Weakened;
  let added: { path: string; test: Test }[] = [];
  const gone: { path: string; test: Test }[] = [];
  const files = new Map<string, { old: Parsed; now: Parsed }>();
  for (const [path, { before, after }] of changes) {
    const marker = pendingMarker.exec(path);
    if (marker && before === undefined) result.pending.push({ text: marker[1], path });
    if (checkFile(path)) result.settings.push({ text: path, path });
    if (/(?:^|\/)\.gitignore$/.test(path)) {
      const old = new Set(before?.split("\n"));
      const now = new Set(after?.split("\n"));
      const hides = [...now].filter(line => line.trim() && !line.startsWith("#") && !old.has(line));
      // 「!」の行を消すと、隠さない例外がなくなる。
      const shown = [...old].filter(line => line.startsWith("!") && !now.has(line)).map(line => `消した ${line}`);
      result.ignored.push(...[...hides, ...shown].map(line => ({ text: `${line}（${path}）`, path })));
    }
    if (!testSide.test(path)) continue;
    if (after === undefined) {
      const moved = [...changes].find(([, other]) => other.before === undefined && other.after === before)?.[0];
      result.deletedFiles.push({ text: `${path}（${moved ? `${moved} に移した` : `${lines(before ?? "")} 行`}）`, path, kept: moved !== undefined && (runs.test(path) ? runs : testSide).test(moved) });
    }
    if (!runs.test(path)) {
      if (before !== undefined && after !== undefined) result.shared.push({ text: path, path });
      continue;
    }
    const old = parse(path, before);
    const now = parse(path, after);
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
  // 別のファイルに移したテストと、題名だけを変えたテストを、消したテストと分ける。
  const renames = new Map<string, string>();
  for (const { path, test } of gone) {
    const same = added.find(other => other.test.name === test.name);
    if (same) {
      added = added.filter(other => other !== same);
      compare(same.path, test, same.test, swapped(test.imports, same.test.imports));
      if (changes.get(path)?.after === undefined && changes.get(same.path)?.before === undefined) renames.set(path, same.path);
      continue;
    }
    const renamed = added.find(other => other.test.text === test.text && !swapped(test.imports, other.test.imports).length);
    result.deletedTests.push({ text: `${path}「${test.name}」（${renamed ? `題名だけを「${renamed.test.name}」に変えた` : `${test.lines} 行`}）`, path, kept: Boolean(renamed) });
    if (!renamed) continue;
    added = added.filter(other => other !== renamed);
    skips(renamed.path, renamed.test, renamed.test.flags.difference(test.flags));
  }
  for (const { path, test } of added) {
    skips(path, test, test.flags);
    // 中のテストは、外側のテストの名前だけで表す。
    const inside = added.some(other => other.path === path && test.name.startsWith(`${other.test.name} > `));
    if (changes.get(path)?.before !== undefined && !inside) result.added.push({ text: `${path}「${test.name}」`, path });
  }
  for (const [from, to] of renames) outside(to, files.get(from)!.old, files.get(to)!.now, []);
  return result;

  /** テストの外側。移したテストの import は、テストごとに比べるので、swaps に入れない。 */
  function outside(path: string, old: Parsed, now: Parsed, swaps: string[]) {
    const notes = [
      ...swaps,
      ...[...now.effects.difference(old.effects)].map(from => `import "${from}" を足した`),
      ...[...old.effects.difference(now.effects)].map(from => `import "${from}" を消した`),
    ];
    if (old.rest !== now.rest || notes.length) result.shared.push({ text: path + (notes.length ? `（${notes.join("、")}）` : ""), path });
  }
  function compare(path: string, was: Test, test: Test, swaps: string[] = []) {
    skips(path, test, test.flags.difference(was.flags));
    // 中のテストを変えると外側のテストも変わるので、外側だけを数える。
    if (test.top && (was.text !== test.text || swaps.length)) result.changed.push({ text: `${path}「${test.name}」${swaps.length ? `（${swaps.join("、")}）` : ""}`, path });
  }
  function skips(path: string, test: Test, flags: Set<string>) {
    if (flags.size) result.skipped.push({ text: `${path}「${test.name}」（${[...flags].join("、")}、${test.lines} 行）`, path });
  }
}
