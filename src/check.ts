// The existing rule fixtures import these helpers from src/check.ts.
import { loadGraph, vetLedger } from "./kernel/graph.ts";

export { ledgerFiles, runRule } from "./kernel/graph.ts";

export function loadLedger(files: string[]) {
  const diagnostic = vetLedger(files);
  if (diagnostic) throw new Error(diagnostic);
  return loadGraph(files);
}
