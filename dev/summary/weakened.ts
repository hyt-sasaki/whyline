import { parseScript, visit } from "../external/script-ast.ts";

/** 1 つのファイルの前後の中身。なければ undefined。 */
export type Change = { before?: string; after?: string };

export type Weakened = Record<keyof typeof headings, string[]>;
export const headings = {
  deletedFiles: "消したテストのファイル",
  deletedTests: "なくなったテスト",
  skipped: "飛ばすようにしたテスト",
  pending: "落ちても不合格にしない印（実装待ち）を足した ID",
  ignored: ".gitignore で隠したもの",
  changed: "中身を変えたテスト",
  shared: "テストの外側（準備のコード、例の一覧、import の相手）や、テストが使うファイルの変更",
  settings: "検査の設定を変えたファイル",
};

// mise.toml と whyline test が動かす場所。画面のテストなど、手で動かすものも入れる。
const runs = /^(?:acceptance|dev|fixtures|\.github\/workflows)\/(?:.*\/)?[^/]*(?:\.(?:test|browser)|-time)\.ts$/;
const testSide = /^(?:acceptance|fixtures|scenarios|dev\/kit-tests)\/|\.(?:test|browser)\.ts$|fixture|\/fake-|\/sandbox\.ts$/;
const settings = new RegExp("^(?:rules|policy|config|\\.github|\\.codex|\\.claude/settings)(?:/|\\.)|^ledger/(?:paths|schema)\\.cue$" +
  "|^(?:mise\\.(?:toml|lock)|hk\\.pkl|oxlint.*|\\.dependency-cruiser\\.mjs|tsconfig\\.json|package\\.json|\\.gitattributes)$");
export const pendingMarker = /^ledger\/pending\/(.+)\.cue$/;
const script = /\.[cm]?[jt]s$/;

type Test = { name: string; top: boolean; flags: Set<string>; lines: number; text: string };
type Parsed = { tests: Map<string, Test>; rest: string; imports: Map<string, string>; effects: Set<string> };

type Part = { start: number; end: number; comment: boolean };

/** コメントと、文字列や正規表現の外の空白の違いを除く。 */
function plain(source: string, parts: Part[], from: number, to: number) {
  let text = "";
  let code = "";
  let at = from;
  // 空白をそろえるのは文字列と正規表現の外だけ。中の空白は、比べる値の違いになる。
  const flush = () => {
    text += code.replace(/\s+/g, " ").replace(/\s+([,)\]}])|([([{])\s+/g, "$1$2");
    code = "";
  };
  for (const { start, end, comment } of parts) {
    if (start < at || end > to) continue;
    code += source.slice(at, start);
    if (!comment) {
      flush();
      text += source.slice(start, end);
    }
    at = end;
  }
  code += source.slice(at, to);
  flush();
  return text.trim();
}

const testCall = /^(?:(?:test|it|describe|suite)|[\w$]+\.(?:test|it|describe|suite))(?:\.(skip|todo|only))?$/;
const flagOption = /\b(skip|todo|only)\b\s*(?::\s*(?!false\b)|[,}])/g;

function parse(path: string, source: string | undefined): Parsed {
  const tests = new Map<string, Test>();
  const imports = new Map<string, string>();
  const effects = new Set<string>();
  if (source === undefined || !script.test(path)) return { tests, imports, effects, rest: source ?? "" };
  const ast = parseScript(path, source);
  const { program, comments } = ast;
  const kept: Part[] = comments.map(({ start, end }) => ({ start, end, comment: true }));
  const calls: { start: number; title: number; end: number; test: Test }[] = [];
  const open: { start: number; test: Test }[] = [];
  const text = (node: { start: number; end: number }) => source.slice(node.start, node.end);
  visit(ast, {
    Literal: ({ start, end }) => { kept.push({ start, end, comment: false }); },
    TemplateLiteral: ({ start, end }) => { kept.push({ start, end, comment: false }); },
    ImportDeclaration: node => {
      // 名前を受け取らない import は、読み込むだけでテストの動きを変えられる。
      if (!node.specifiers.length) effects.add(node.source.value);
      for (const specifier of node.specifiers) {
        // 同じ相手から、別の名前の関数を同じ名前で使う変更も見分ける。
        const name = specifier.type === "ImportSpecifier" ? ` の ${text(specifier.imported)}` : "";
        imports.set(specifier.local.name, node.source.value + name);
      }
    },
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
      const test = { name: key, top: open.length === 0, flags, lines: lines(text(node)), text: "" };
      tests.set(key, test);
      open.push({ start: node.start, test });
      calls.push({ start: node.start, title: first.end, end: node.end, test });
    },
    "CallExpression:exit": node => { if (open.at(-1)?.start === node.start) open.pop(); },
  });
  kept.sort((a, b) => a.start - b.start || b.end - a.end);
  for (const { title, end, test } of calls) test.text = plain(source, kept, title, end);
  const outside: string[] = [];
  let at = 0;
  const cuts = [...program.body.filter(node => node.type === "ImportDeclaration"), ...calls.filter(call => call.test.top)];
  for (const { start, end } of cuts.sort((a, b) => a.start - b.start)) {
    outside.push(plain(source, kept, at, start));
    at = end;
  }
  outside.push(plain(source, kept, at, source.length));
  return { tests, imports, effects, rest: outside.filter(part => !/^[\s);]*$/.test(part)).join("\n") };
}

const lines = (text: string) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** 差分から、検査を弱めた可能性のある所を並べる。弱めたかどうかは決めない。 */
export function weakened(changes: Map<string, Change>): Weakened {
  const result = Object.fromEntries(Object.keys(headings).map(key => [key, [] as string[]])) as Weakened;
  let added: { path: string; test: Test }[] = [];
  const gone: { path: string; test: Test }[] = [];
  for (const [path, { before, after }] of changes) {
    const marker = pendingMarker.exec(path);
    if (marker && before === undefined) result.pending.push(marker[1]);
    if (settings.test(path)) result.settings.push(path);
    if (/(?:^|\/)\.gitignore$/.test(path)) {
      const old = new Set(before?.split("\n"));
      const now = new Set(after?.split("\n"));
      const hides = [...now].filter(line => line.trim() && !line.startsWith("#") && !old.has(line));
      // 「!」の行を消すと、隠さない例外がなくなる。
      const shown = [...old].filter(line => line.startsWith("!") && !now.has(line)).map(line => `消した ${line}`);
      result.ignored.push(...[...hides, ...shown].map(line => `${line}（${path}）`));
    }
    if (!testSide.test(path)) continue;
    if (after === undefined) {
      const moved = [...changes].find(([, other]) => other.before === undefined && other.after === before)?.[0];
      result.deletedFiles.push(`${path}（${moved ? `${moved} に移した` : `${lines(before ?? "")} 行`}）`);
    }
    if (!runs.test(path)) {
      if (before !== undefined && after !== undefined) result.shared.push(path);
      continue;
    }
    const old = parse(path, before);
    const now = parse(path, after);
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
    const swapped = [...old.imports].filter(([name, from]) => now.imports.has(name) && now.imports.get(name) !== from);
    const notes = [
      ...swapped.map(([name, from]) => `${name} の import の相手を ${from} から ${now.imports.get(name)} に`),
      ...[...now.effects.difference(old.effects)].map(from => `import "${from}" を足した`),
      ...[...old.effects.difference(now.effects)].map(from => `import "${from}" を消した`),
    ];
    if (old.rest !== now.rest || notes.length) result.shared.push(path + (notes.length ? `（${notes.join("、")}）` : ""));
  }
  // 別のファイルに移したテストと、題名だけを変えたテストを、消したテストと分ける。
  for (const { path, test } of gone) {
    const same = added.find(other => other.test.name === test.name);
    if (same) {
      added = added.filter(other => other !== same);
      compare(same.path, test, same.test);
      continue;
    }
    const renamed = added.find(other => other.test.text === test.text);
    result.deletedTests.push(`${path}「${test.name}」（${renamed ? `題名だけを「${renamed.test.name}」に変えた` : `${test.lines} 行`}）`);
    if (!renamed) continue;
    added = added.filter(other => other !== renamed);
    skips(renamed.path, renamed.test, renamed.test.flags.difference(test.flags));
  }
  for (const { path, test } of added) skips(path, test, test.flags);
  return result;

  function compare(path: string, was: Test, test: Test) {
    skips(path, test, test.flags.difference(was.flags));
    // 中のテストを変えると外側のテストも変わるので、外側だけを数える。
    if (test.top && was.text !== test.text) result.changed.push(`${path}「${test.name}」`);
  }
  function skips(path: string, test: Test, flags: Set<string>) {
    if (flags.size) result.skipped.push(`${path}「${test.name}」（${[...flags].join("、")}、${test.lines} 行）`);
  }
}
