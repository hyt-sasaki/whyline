import { createRequire } from "node:module";
import { join, posix } from "node:path";
import type * as TypeScript from "typescript-for-deps";

type Parser = Pick<typeof TypeScript,
  "createSourceFile" | "forEachChild" | "isCallExpression" | "isExportDeclaration" | "isExternalModuleReference" |
  "isIdentifier" | "isImportDeclaration" | "isStringLiteralLike" | "ScriptTarget" | "ScriptKind" | "SyntaxKind">;

function loadParser(): Parser {
  const project = createRequire(join(process.cwd(), "package.json"));
  const kit = createRequire(import.meta.url);
  const candidates = [[project, "typescript"], [kit, "typescript"], [kit, "typescript-for-deps"]] as const;
  const functions = ["createSourceFile", "forEachChild", "isCallExpression", "isExportDeclaration",
    "isExternalModuleReference", "isIdentifier", "isImportDeclaration", "isStringLiteralLike"];
  for (const [require, name] of candidates) {
    let candidate: Partial<Parser> | null;
    try {
      candidate = require(name) as Partial<Parser> | null;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND") continue;
      throw error;
    }
    if (candidate && candidate.ScriptTarget && candidate.ScriptKind && candidate.SyntaxKind &&
      functions.every((fn) => typeof candidate?.[fn as keyof Parser] === "function")) return candidate as Parser;
  }
  throw new Error("受け入れテストのファイル参照を調べるには TypeScript のパーサーが必要です");
}

export function acceptancePathReader(): (test: string, contents: string) => string[] {
  const ts = loadParser();
  return (test, contents) => {
    const path = posix.dirname(test);
    const result = new Set<string>();
    const source = ts.createSourceFile(test, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (node: TypeScript.Node): void => {
      if (ts.isStringLiteralLike(node) && node.text && !posix.isAbsolute(node.text)) {
        const owner = node.parent;
        const moduleSpecifier = ((ts.isImportDeclaration(owner) || ts.isExportDeclaration(owner)) && owner.moduleSpecifier === node) ||
          (ts.isExternalModuleReference(owner) && owner.expression === node) ||
          (ts.isCallExpression(owner) && owner.arguments[0] === node &&
            (owner.expression.kind === ts.SyntaxKind.ImportKeyword ||
              (ts.isIdentifier(owner.expression) && owner.expression.text === "require")));
        if (!moduleSpecifier || /^\.\.?\//.test(node.text)) result.add(posix.join(path, node.text));
        if (!moduleSpecifier) result.add(posix.normalize(node.text));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return [...result];
  };
}
