import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ledgerFiles } from "../src/kernel/ledger-files.ts";
import { baseCommit } from "./check-base.ts";

type Nodes = Record<string, { kind: string; depends_on?: string[] }>;
const kinds = new Set(["Req", "Spec"]);
const options = { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 };

function nodes(dir: string): Nodes {
  return JSON.parse(execFileSync("cue", ["export", ...ledgerFiles(dir), "-e", "nodes"], {
    ...options, encoding: "utf8",
  }));
}

function baseNodes(): Nodes {
  // 基点のスキーマと定義ファイルを一緒に評価し、作業中の定義と混ぜない。
  const archive = execFileSync("git", ["archive", baseCommit(process.cwd()), "ledger"], options);
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-req-base-"));
  execFileSync("tar", ["-xf", "-"], { ...options, cwd: dir.path, input: archive });
  return nodes(join(dir.path, "ledger"));
}

try {
  const before = baseNodes();
  const current = nodes("ledger");
  const added = Object.keys(current).filter(id => kinds.has(current[id].kind) && !kinds.has(before[id]?.kind));
  const referenced = new Set(Object.values(current).flatMap(node =>
    node.kind === "Decision" ? node.depends_on ?? [] : []));
  const missing = added.filter(id => !referenced.has(id)).sort();
  for (const id of missing) {
    console.error(`${id} を足す理由を ledger/decisions.cue の Decision に書き、depends_on で指してください。`);
  }
  console.log(`追加した REQ と SPEC の照合: ${added.length} 件、違反 ${missing.length} 件`);
  if (missing.length) process.exitCode = 1;
} catch (error) {
  console.error("追加した REQ と SPEC を照合できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
