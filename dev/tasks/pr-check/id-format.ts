import { ID_BODY } from "../../../src/kernel/id.ts";
import { exportCue } from "../../modules/external/cue.ts";

// Use the local schema for both checks. Never compile a pattern supplied by a PR.
export function idFormat() {
  const prefix = JSON.parse(exportCue(["ledger/schema.cue", "-e", "#IDPrefix"])) as string;
  return {
    prefixes: prefix.split("|").map((name) => name + "-"),
    pattern: new RegExp(`\\b(?:${prefix})-${ID_BODY}\\b`, "g"),
  };
}
