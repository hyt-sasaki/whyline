import { lstatSync, mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { changedFiles, extractArchive, filesAt, mergeBase } from "../../modules/external/git.ts";

export type SamePair = { files: [string, string]; values: string[] };

// 生成した物と配置し直した物には、元のファイルと同じ値が必ずある。Markdown は値を説明するために書く。
const skipped = /^(?:\.claude|\.codex|\.agents)\/|^\.yomiyasu|(?:^|[/.-])lock\b|\.(?:html|patch|md)$/;
const testSide = /\.test\.|^(?:acceptance|test-support|fixtures|scenarios)\/|kit-tests\/|fixture/;
const separate = /^(?:acceptance|test-support|fixtures|scenarios)\//;
// 5 つ以上のファイルにある値は、ありふれた書き方とみなす。
const maxFiles = 4;

const importLine = /^\s*(?:import|export)\b.*\bfrom\b|^\s*import\b|\bimport\(|require\(/;
const option = /(?<![\w-])--[a-z][a-z-]{5,}(?:=[\w./-]+)?/g;
const fileName = /[\w.-]*\w\.(?:tgz|zip|json|sh|ya?ml|toml|cue|ts|cjs|mjs|rego)\b/g;
const quoted = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\\n]|\\.)*)`/g;
const sentence = /[ぁ-んァ-ヶ一-龠ー、。「」]{15,}/;
const placeholder = /\$\{[^}]*\}|\\\([^)]*\)|\\n/;
const trivial = /^(?:node:.*|[^\p{L}\p{N}_]*[\p{L}\p{N}_]{1,5}[^\p{L}\p{N}_]*|[ぁ-ん].{0,12}ください。?)$/u;
// REQ などの ID も 1 語として除く。
const oneWord = /^[\p{L}\p{N}_-]+$/u;

const isOption = (value: string) => /^--\S+$/.test(value);
const isPath = (value: string) => /^[\w.@-]*[/.][\w./@-]*$/.test(value) && /[a-z]{3}/.test(value);

function candidates(source: string): Set<string> {
  const values = new Set<string>();
  for (const line of source.split("\n")) {
    if (importLine.test(line)) continue;
    for (const [value] of line.matchAll(option)) values.add(value);
    for (const [value] of line.matchAll(fileName)) values.add(value);
    for (const [, ...groups] of line.matchAll(quoted)) {
      const text = groups.find(group => group !== undefined)!;
      for (const piece of text.split(placeholder)) {
        const value = piece.trim();
        // 変数で切れた文の断片は、短いと偶然重なる。
        const min = value !== text.trim() && /[ぁ-ん]/.test(value) ? 15 : 6;
        if (value.length >= min && /[A-Za-zぁ-龠]/.test(value) && !trivial.test(value)) values.add(value);
      }
    }
    for (const [value] of line.matchAll(new RegExp(sentence, "g"))) values.add(value);
  }
  return values;
}

function contents(commit: string): Map<string, string> {
  const files = new Map<string, string>();
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-same-values-"));
  extractArchive(commit, [], dir.path);
  for (const path of filesAt({}, commit)) {
    const file = join(dir.path, path);
    if (!skipped.test(path) && lstatSync(file, { throwIfNoEntry: false })?.isFile()) files.set(path, readFileSync(file, "utf8"));
  }
  return files;
}

const stem = (path: string) => basename(path).replace(/(?:\.test|\.browser)?\.\w+$/, "");

// テストどうしや、テストとその相手は、ずれを見つけるためにわざと別々に書く。
function keptSeparate(a: string, b: string) {
  const tests = [a, b].filter(path => testSide.test(path)).length;
  return tests === 2 || separate.test(a) || separate.test(b) || (tests === 1 && stem(a) === stem(b));
}

// 1 組の値から、偶然の重なりと、ほかの値の一部だけの重なりを除く。
function meaningful(files: [string, string], found: Set<string>, names: Set<string>): string[] {
  const withTest = files.some(path => testSide.test(path));
  const kept = [...found].filter(value => {
    if (isPath(value) || sentence.test(value)) return true;
    return !withTest && (isOption(value) || (value.length >= 10 && !oneWord.test(value)));
  });
  const longest = kept.filter(value => !kept.some(other => other !== value && other.includes(value)));
  const options = longest.filter(isOption);
  const others = longest.filter(value => !isOption(value) && !names.has(basename(value)));
  // ツールのオプションは 1 つだけなら偶然重なる。
  return others.length || options.length >= 2 ? [...others, ...options] : [];
}

// 「同じ値が書かれているファイル」の数が増えた値を、ファイルの組ごとに並べる。
export function samePairs(base: string, head: string): SamePair[] {
  const from = mergeBase(base, head);
  const changed = [...changedFiles({}, from, head).keys()];
  if (!changed.length) return [];
  const before = contents(from);
  const after = contents(head);
  const pairs = new Map<string, { files: [string, string]; found: Set<string> }>();
  const holders = (files: Map<string, string>, value: string) =>
    [...files].filter(([, source]) => source.includes(value)).map(([path]) => path);
  for (const path of changed) {
    const source = after.get(path);
    if (source === undefined) continue;
    const old = before.get(path) ?? "";
    for (const value of candidates(source)) {
      if (old.includes(value)) continue;
      const now = holders(after, value);
      if (now.length < 2 || now.length > maxFiles || now.length <= holders(before, value).length) continue;
      for (const other of now) {
        if (other === path || keptSeparate(path, other)) continue;
        const files: [string, string] = path < other ? [path, other] : [other, path];
        const key = files.join("\0");
        const pair = pairs.get(key) ?? { files, found: new Set() };
        pair.found.add(value);
        pairs.set(key, pair);
      }
    }
  }
  const names = new Set([...after.keys()].map(path => basename(path)));
  return [...pairs.values()]
    .map(({ files, found }) => ({ files, values: meaningful(files, found, names) }))
    .filter(({ values }) => values.length)
    .sort((a, b) => b.values.length - a.values.length || (a.files.join("\0") < b.files.join("\0") ? -1 : 1));
}

const answerTitle = "同じ値を書いた場所";

// 開いた <details> の中身を、対になる </details> まで返す。
function untilClosed(content: string): string {
  let depth = 1;
  for (const { 0: tag, index } of content.matchAll(/<(\/?)details\b[^>]*>/gi)) {
    depth += tag.startsWith("</") ? -1 : 1;
    if (!depth) return content.slice(0, index);
  }
  return content;
}

// 題が「同じ値を書いた場所」の <details> から、項目ごとの文を読む。
function answers(html: string): string[] {
  const body = html.replace(/<!--[^]*?-->/g, "");
  return [...body.matchAll(/<details\b[^>]*>\s*<summary\b[^>]*>([^]*?)<\/summary>/gi)]
    .filter(([, title]) => title.includes(answerTitle))
    .flatMap(({ 0: start, index }) => untilClosed(body.slice(index + start.length)).split(/<li\b[^>]*>/i).slice(1))
    .map(item => item.replace(/<\/li>[^]*$/i, "").replace(/<[^>]*>/g, " "));
}

function answersFor(item: string, files: [string, string]): boolean {
  const places = files.map(path => new RegExp(`(?<![\\w./@-])${RegExp.escape(path)}(?![\\w/@-]|\\.\\w)`).exec(item));
  if (!places.every(place => place !== null)) return false;
  const rest = item.slice(Math.max(...places.map(place => place.index + place[0].length)));
  // 「結合：」の後ろには図の線の番号、「関係ない：」の後ろには理由が要る。
  return rest.split(/(?=結合：|関係ない：)/).some(part => /^(?:結合|関係ない)：[^]*[\p{L}\p{N}]/u.test(part));
}

export function unansweredPairs(html: string, pairs: SamePair[]): SamePair[] {
  const items = pairs.length ? answers(html) : [];
  return pairs.filter(({ files }) => !items.some(item => answersFor(item, files)));
}

export const answerGuide = `<details><summary>${answerTitle}</summary> の中の <ul> に、組ごとに 1 つの <li> で、` +
  "2 つのパスと次のどちらかを書いてください。\n" +
  "  結合：②（片方だけを変えると困る。図に線を足し、その番号を書く）\n" +
  "  関係ない：（片方だけを変えても困らない理由を書く）\n" +
  "片方からもう片方を読む形に直した組は、一覧から消えます。";

export function formatPair({ files, values }: SamePair): string {
  return [files.join(" と "), ...values.map(value => "  " + value)].join("\n");
}

if (import.meta.main) {
  try {
    const [base, head, ...extra] = process.argv.slice(2);
    if (!base || !head || extra.length) throw new Error("使い方: mise run same-values -- <base> <head>");
    const pairs = samePairs(base, head);
    console.log([...pairs.map(formatPair), `同じ値を書いたファイルの組：${pairs.length} 件`].join("\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
