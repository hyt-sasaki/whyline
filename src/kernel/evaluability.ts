import { CannotEvaluate } from "../external/cannot-evaluate.ts";
import { requireBase } from "../external/git.ts";
import type { ToolMeta } from "./permissions.ts";

export { checkLedger } from "../external/cue.ts";
export { requireBase };

export const CANNOT_EVALUATE = 2;
export const CANNOT_EVALUATE_PREFIX = "cannot evaluate:";

/** 評価できずに止まった理由を出し、終了コードを返す。次にすることがない想定外のエラーにも、それを足す。 */
export function reportStop(error: unknown): number {
  const { message } = error instanceof CannotEvaluate ? error : new CannotEvaluate(error instanceof Error ? error.message : String(error),
    "mise install で必要なツールをそろえ、同じコマンドをもう一度実行してください。また止まるときは、この文を添えて https://github.com/hyt-sasaki/whyline/issues に知らせてください。");
  console.error(CANNOT_EVALUATE_PREFIX, message);
  return CANNOT_EVALUATE;
}

export function unusableArgs({ name, usage }: ToolMeta, args: string[]) {
  return new CannotEvaluate(`この引数では実行できません: ${["whyline", name, ...args].join(" ")}`, `次の形で実行してください。\nUsage: ${usage}`);
}

export function baseFromArgs(tool: ToolMeta, args: string[]): string {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw unusableArgs(tool, args);
  }
  return requireBase(args[1]);
}
