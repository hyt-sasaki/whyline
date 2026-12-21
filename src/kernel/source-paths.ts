import { readFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync, Visitor, type Node } from "oxc-parser";
import { ResolverFactory } from "oxc-resolver";

function acceptancePaths(test: string, contents: string, resolve: (specifier: string) => string | undefined): string[] {
  const { program, errors } = parseSync(test, contents);
  if (errors.length) throw new Error(`受け入れテスト ${test} を構文解析できません: ${errors[0].message}`);
  const modules = new Map<number, string>();
  const strings = new Map<number, string>();
  const literal = (node: Node | null | undefined) => {
    if (node?.type === "Literal" && typeof node.value === "string") return node.value;
    if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked ?? undefined;
  };
  const module = (node: Node | null | undefined) => {
    const value = literal(node);
    if (node && value !== undefined) modules.set(node.start, value);
  };
  new Visitor({
    ImportDeclaration: (node) => module(node.source),
    ExportNamedDeclaration: (node) => module(node.source),
    ExportAllDeclaration: (node) => module(node.source),
    ImportExpression: (node) => module(node.source),
    TSExternalModuleReference: (node) => module(node.expression),
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && node.callee.name === "require") module(node.arguments[0]);
    },
    Literal: (node) => {
      if (typeof node.value === "string") strings.set(node.start, node.value);
    },
    TemplateLiteral: (node) => {
      const value = literal(node);
      if (value !== undefined) strings.set(node.start, value);
    },
  }).visit(program);
  const result = new Set<string>();
  for (const [start, value] of strings) {
    if (!value || posix.isAbsolute(value)) continue;
    if (modules.has(start)) {
      if (!/^\.\.?\//.test(value)) continue;
      const path = resolve(value);
      if (path) result.add(path);
      continue;
    }
    result.add(posix.join(posix.dirname(test), value));
    result.add(posix.normalize(value));
  }
  return [...result];
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = process.argv[2];
  const { tests, files } = JSON.parse(readFileSync(0, "utf8")) as { tests: [string, string][]; files: string[] };
  const tracked = new Set(files);
  const resolver = new ResolverFactory({
    extensions: [".js", ".json", ".node", ".ts", ".tsx"],
    conditionNames: ["node", "require"],
    symlinks: false,
  });
  const paths = tests.flatMap(([test, contents]) => acceptancePaths(test, contents, (specifier) => {
    const resolved = resolver.sync(dirname(join(root, test)), specifier).path;
    if (!resolved) return;
    const path = relative(root, resolved);
    return tracked.has(path) ? path : undefined;
  }));
  console.log(JSON.stringify(paths));
}
