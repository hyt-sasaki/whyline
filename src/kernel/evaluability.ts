import { requireBase } from "../external/git.ts";

export { checkLedger } from "../external/cue.ts";
export { requireBase };

export const CANNOT_EVALUATE = 2;
export const CANNOT_EVALUATE_PREFIX = "cannot evaluate:";

export function baseFromArgs(tool: string, args: string[]): string {
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--base" || !args[1])) {
    throw new Error(`Usage: whyline ${tool} [--base <ref>]`);
  }
  return requireBase(args[1] ? [args[1]] : undefined);
}
