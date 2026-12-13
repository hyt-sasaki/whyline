// The existing rule fixtures import these helpers from src/check.ts.
import { loadGraph } from "./kernel/graph.ts";

export { ledgerFiles, runRule } from "./kernel/graph.ts";

export function loadLedger(files: string[]) {
  const result = loadGraph(files);
  if ("diagnostic" in result) throw new Error(result.diagnostic);
  return result.store;
}
