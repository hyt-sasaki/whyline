// JavaScript と TypeScript の import を、2 つのコミットで比べる。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative } from "node:path";
import { Visitor, type Node } from "oxc-parser";
import { ResolverFactory } from "oxc-resolver";
import { commits, extract, filesOf } from "./git.ts";
import { parseScript } from "./source.ts";

const code = /\.[cm]?[jt]sx?$/;
type Change = "added" | "removed" | "unchanged";
type Target = { to: string; kind: "file" | "package" | "node" };
export type Edge = Target & { from: string; change: Change };
/** reason は、調べるファイルがなく、依存を 0 件とした理由。 */
export type Dependencies = { edges: Edge[]; unresolved: { from: string; import: string; change: Change }[]; reason?: string };

/** import、再公開、動的な import、型の import、require に書いてある相手。相手を文字列で書いていないものは分からないので除く。 */
function importsOf(path: string, text: string): string[] {
  const found = new Set<string>();
  const add = (node: Node | null | undefined) => {
    if (node?.type === "Literal" && typeof node.value === "string") found.add(node.value);
    if (node?.type === "TemplateLiteral" && !node.expressions.length) found.add(node.quasis[0].value.cooked ?? "");
  };
  new Visitor({
    ImportDeclaration: (node) => add(node.source),
    ExportNamedDeclaration: (node) => add(node.source),
    ExportAllDeclaration: (node) => add(node.source),
    ImportExpression: (node) => add(node.source),
    TSImportType: (node) => add(node.source),
    TSExternalModuleReference: (node) => add(node.expression),
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && node.callee.name === "require") add(node.arguments[0]);
    },
  }).visit(parseScript(path, text).program);
  return [...found];
}

/** tsconfig.json の extends に書いてある相手。 */
function extended(file: string): string[] {
  const { program } = parseScript(file + ".ts", `(${readFileSync(file, "utf8")}\n)`);
  const found: string[] = [];
  new Visitor({
    Property: ({ key, value }) => {
      if (key.type !== "Literal" || key.value !== "extends") return;
      for (const item of value.type === "ArrayExpression" ? value.elements : [value]) {
        if (item?.type === "Literal" && typeof item.value === "string") found.push(item.value);
      }
    },
  }).visit(program);
  return found.map(name => name.startsWith(".") ? join(dirname(file), name) : name);
}

/** 画像や CSS は、「a.css?inline」のように書けるので、ファイルを探すときは「?」から後ろを除く。 */
const withoutQuery = (name: string) => name.replace(/(?!^)\?.*$/, "");

function resolverFor(dir: string, files: Set<string>) {
  const resolver = new ResolverFactory({
    tsconfig: "auto", builtinModules: true, conditionNames: ["types", "import", "require", "node", "default"],
    extensions: [".ts", ".tsx", ".d.ts", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"],
    // TypeScript では、変換したあとの名前で import を書ける。
    extensionAlias: { ".js": [".ts", ".tsx", ".d.ts", ".js", ".jsx"], ".jsx": [".tsx", ".d.ts", ".jsx"], ".mjs": [".mts", ".d.mts", ".mjs"], ".cjs": [".cts", ".d.cts", ".cjs"] },
  });
  const checked = new Set<string>();

  /** tsconfig.json の別名。継承した設定を読めないと、別名を見落とすので止まる。 */
  function aliases(file: string): string[] {
    let config;
    try {
      config = resolver.findTsconfigSync(file);
    } catch (error) {
      throw new Error(`tsconfig.json を読めません: ${String(error).replaceAll(dir + "/", "")}`);
    }
    if (!config) return [];
    const [path] = config.tsconfigFilePaths;
    if (!checked.has(path)) {
      const wanted = new Set(config.tsconfigFilePaths.flatMap(extended));
      if (wanted.size >= config.tsconfigFilePaths.length) {
        throw new Error(`${relative(dir, path)} が extends で受け継ぐ設定のうち、読めないものがあります（${[...wanted].map(name => name.replace(dir + "/", "")).join("、")}）。` +
          "パッケージの設定なら、パッケージを入れてから動かし直してください");
      }
      checked.add(path);
    }
    return Object.keys(config.tsconfig.compilerOptions?.paths ?? {}).filter(name => name !== "*");
  }

  return (from: string, name: string): Target | undefined => {
    const file = join(dir, from);
    const names = aliases(file);
    const { path, builtin } = resolver.resolveFileSync(file, withoutQuery(name));
    if (builtin) return { to: builtin.resolved, kind: "node" };
    const inside = path && relative(dir, path);
    if (inside && files.has(inside)) return { to: inside, kind: "file" };
    if (name.startsWith(".") || names.some(alias => alias === name || (alias.endsWith("*") && name.startsWith(alias.slice(0, -1))))) return;
    const packageName = name.includes(":") ? name : /^(@[^/]+\/)?[^/@~#][^/]*/.exec(name)?.[0];
    return packageName ? { to: packageName, kind: "package" } : undefined;
  };
}

type Found = Map<string, { from: string; import?: string; target?: Target }>;

/** コミットの import を読む。調べるファイルがなければ undefined。 */
function inspect(root: string, commit: string, place: string): Found | undefined {
  const files = filesOf(root, commit);
  const sources = files.filter(path => code.test(path) && (!place || path === place || path.startsWith(place + "/")));
  if (!sources.length) return;
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "whyline-explainer-")));
  try {
    extract(root, commit, files.filter(path => code.test(path) || path.endsWith(".json")), dir);
    const imports = sources.flatMap(from => importsOf(from, readFileSync(join(dir, from), "utf8")).map(name => ({ from, name })));
    // import で使う画像や CSS は、中身を読まないので、空のファイルを置く。別名で書いても見つかる。
    const used = new Set(imports.map(({ name }) => basename(withoutQuery(name))));
    for (const path of files) {
      if (!used.has(basename(path)) || existsSync(join(dir, path))) continue;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), "");
    }
    // tsconfig.json は、入れたパッケージの設定を受け継ぐことがある。
    for (const name of ["node_modules", "apm_modules"]) {
      if (existsSync(join(root, name)) && !existsSync(join(dir, name))) symlinkSync(join(root, name), join(dir, name), "dir");
    }
    const resolve = resolverFor(dir, new Set(files));
    const found: Found = new Map();
    for (const { from, name } of imports) {
      const target = resolve(from, name);
      found.set(JSON.stringify([from, target ? target.to : name, !target]), { from, import: name, target });
    }
    return found;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function deps(before: string, after: string, place = "src"): Dependencies {
  const range = commits(before, after);
  const folder = posix.join(place, ".").replace(/^\.$|\/$/g, "");
  const [base, head] = range.commits.map(commit => inspect(range.root, commit, folder));
  if (!base && !head) {
    return { edges: [], unresolved: [], reason: `${folder || "リポジトリ"} に JavaScript と TypeScript のファイルがありません。別の場所にあれば、--in で渡してください` };
  }
  const all = [...new Map([...base ?? [], ...head ?? []])].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([key, found]) => ({ ...found, change: (!base?.has(key) ? "added" : !head?.has(key) ? "removed" : "unchanged") as Change }));
  const edges = all.flatMap(({ from, target, change }) => target ? [{ from, ...target, change }] : []);
  const touched = new Set(edges.filter(({ change }) => change !== "unchanged").flatMap(({ from, to }) => [from, to]));
  return {
    edges: edges.filter(({ from, to, kind, change }) => change !== "unchanged" || (kind === "file" && (touched.has(from) || touched.has(to)))),
    unresolved: all.flatMap(({ from, import: name = "", target, change }) => target ? [] : [{ from, import: name, change }]),
  };
}
