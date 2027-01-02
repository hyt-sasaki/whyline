import { extname, posix } from "node:path";
import { parseSync, Visitor } from "oxc-parser";

/** 構文を読む。読めないファイルは、空として扱わずに止める。 */
export function parseScript(path: string, source: string) {
  // .js にも JSX を書くリポジトリがある。
  const { program, errors, comments } = parseSync(path, source, [".js", ".mjs", ".cjs"].includes(extname(path)) ? { lang: "jsx" } : {});
  if (errors.length) throw new Error(`${path} の構文を読めません: ${errors[0].message}`);
  return { program, comments };
}

/** 型、lint、計測の検査を止めるコメント。ほかのコメントと違い、足すと検査が弱くなる。 */
const directive = /@ts-(?:nocheck|ignore|expect-error)\b|\b(?:eslint|oxlint)-disable|\b(?:biome|deno-lint)-ignore|\b(?:c8|v8|istanbul) ignore\b/;

/** 前後を比べるために、TypeScript のファイルを読む。文のそろえ方と import の読み方を、ここだけで決める。 */
export function readSource(path: string, source: string) {
  const { program, comments } = parseScript(path, source);
  const parts = comments.map(({ start, end, value }) => ({ start, end, comment: !directive.test(value) }));
  // セミコロンを省いた文は、改行の所で終わる。改行は空白にそろえるので、終わりを残す。
  const closed = ({ end }: { end: number }) => { if (source[end - 1] !== ";") ends.push(end); };
  const ends: number[] = [];
  const literal = ({ start, end }: { start: number; end: number }) => { parts.push({ start, end, comment: false }); };
  new Visitor({ Literal: literal, TemplateLiteral: literal, TSTemplateLiteralType: literal,
    ExpressionStatement: closed, VariableDeclaration: closed, ReturnStatement: closed, ThrowStatement: closed, BreakStatement: closed, ContinueStatement: closed, PropertyDefinition: closed }).visit(program);
  parts.sort((a, b) => a.start - b.start || b.end - a.end);
  ends.sort((a, b) => a - b);

  // 名前ごとの import の相手。同じ名前のまま別のものを import しても、使う側の文は変わらない。
  const imports = new Map<string, string>();
  // 名前を受け取らない import は、読み込むだけでテストの動きを変えられる。
  const effects = new Set<string>();
  for (const node of program.body) {
    if (node.type !== "ImportDeclaration") continue;
    // 別のフォルダーに移しても同じ相手だと分かるように、リポジトリのパスにそろえる。
    const from = /^\.\.?\//.test(node.source.value) ? posix.join(posix.dirname(path), node.source.value) : node.source.value;
    if (!node.specifiers.length) effects.add(from);
    for (const specifier of node.specifiers) {
      const name = specifier.type === "ImportSpecifier" ? ` の ${source.slice(specifier.imported.start, specifier.imported.end)}` : "";
      imports.set(specifier.local.name, from + name);
    }
  }

  /** 説明のコメントと、文字列や正規表現の外の空白の違いを除く。中の空白は、比べる値の違いになるので残す。 */
  function plain(from: number, to: number) {
    let text = "";
    let code = "";
    let at = from;
    const marks = ends.filter(end => end >= from && end < to);
    const take = (until: number) => {
      while (marks.length && marks[0] <= until) {
        const end = marks.shift()!;
        if (end < at) continue;
        code += source.slice(at, end) + ";";
        at = end;
      }
      code += source.slice(at, until);
    };
    const flush = () => {
      text += code.replace(/\s+/g, " ").replace(/\s+([,;.)\]}])|([([{])\s+/g, "$1$2");
      code = "";
    };
    for (const { start, end, comment } of parts) {
      if (start < at || end > to) continue;
      take(start);
      // 前後の語をつなげないように、空白に替える。
      if (comment) code += " ";
      else {
        flush();
        text += source.slice(start, end);
      }
      at = end;
    }
    take(to);
    flush();
    return text.trim();
  }

  /** 文の中で使う名前と、その import の相手。 */
  function importsIn(text: string) {
    const words = new Set(text.match(/[\w$]+/g));
    return new Map([...imports].filter(([name]) => words.has(name)));
  }

  return { program, imports, effects, plain, importsIn };
}

/** 前後のどちらにもある名前のうち、import の相手が変わったもの。 */
export function swapped(before: Map<string, string>, after: Map<string, string>) {
  return [...before].filter(([name, from]) => after.has(name) && after.get(name) !== from)
    .map(([name, from]) => `${name} の import の相手を ${from} から ${after.get(name)} に`);
}
