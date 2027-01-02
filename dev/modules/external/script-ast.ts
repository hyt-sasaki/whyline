import { parseSync, Visitor } from "oxc-parser";

/** 構文解析する。読めないファイルは、空として扱わずに止める。 */
export function parseScript(path: string, source: string) {
  const { program, errors, comments } = parseSync(path, source);
  if (errors.length) throw new Error(`${path} を構文解析できません: ${errors[0].message}`);
  return { program, comments };
}

/** 構文の種類ごとの処理を、コードの順に呼ぶ。 */
export function visit({ program }: ReturnType<typeof parseScript>, handlers: ConstructorParameters<typeof Visitor>[0]): void {
  new Visitor(handlers).visit(program);
}
