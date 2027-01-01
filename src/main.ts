#!/usr/bin/env node
import { canStart } from "./kernel/check-node.ts";
import type { ToolMeta } from "./kernel/permissions.ts";

async function main([name, ...args]: string[]) {
  const { spawnSync } = await import("node:child_process");
  const path = await import("node:path");
  const { CannotEvaluate } = await import("./external/cannot-evaluate.ts");
  const { repositoryRoot } = await import("./external/git.ts");
  const { CANNOT_EVALUATE, reportStop } = await import("./kernel/evaluability.ts");
  const { nodePermissions } = await import("./kernel/permissions.ts");
  const modules = await Promise.all([
    import("./tools/init.ts"), import("./tools/check.ts"), import("./tools/guard.ts"),
    import("./tools/route.ts"), import("./tools/query.ts"), import("./tools/test.ts"),
  ]);
  const tools = modules.map(({ meta }) => meta) satisfies ToolMeta[];
  const tool = tools.find((entry) => entry.name === name);
  if (!tool) {
    return reportStop(new CannotEvaluate(name === undefined ? "コマンドがありません。" : `使えないコマンドです: ${name}`,
      `次のどれかを実行してください。\nUsage: ${tools.map(({ usage }) => usage).join(" | ")}`));
  }
  const kit = path.join(import.meta.dirname, "..");
  // A hook can start below the ledger. Its input still carries the original cwd.
  const cwd = tool.category === "guard" ? repositoryRoot() : process.cwd();
  const { status, signal, error } = spawnSync(process.execPath, [
    ...nodePermissions(tool.category, [cwd, kit]),
    path.join(import.meta.dirname, "tools", tool.name + path.extname(import.meta.filename)),
    ...args,
  ], { cwd, stdio: "inherit" });
  if (!error && !signal) return status ?? CANNOT_EVALUATE;
  const code = reportStop(error ?? signal);
  return tool.category === "guard" ? 1 : code;
}

const args = process.argv.slice(2);
if (await canStart(args[0] === "guard" ? "guard" : "cli")) process.exitCode = await main(args);
