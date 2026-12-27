#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { extname, join } from "node:path";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "./kernel/evaluability.ts";
import { nodePermissions } from "./kernel/permissions.ts";
import type { ToolMeta } from "./kernel/permissions.ts";
import { meta as check } from "./tools/check.ts";
import { meta as guard } from "./tools/guard.ts";
import { meta as init } from "./tools/init.ts";
import { meta as query } from "./tools/query.ts";
import { meta as route } from "./tools/route.ts";
import { meta as test } from "./tools/test.ts";

const tools = [check, guard, init, query, route, test] satisfies ToolMeta[];
const [name, ...args] = process.argv.slice(2);
const tool = tools.find((entry) => entry.name === name);
if (!tool) {
  console.error("Usage: whyline init | whyline check [--base <ref>] | whyline guard | whyline route [--base <ref>] | whyline query impact <ID> | whyline query roadmap | whyline test");
  process.exitCode = CANNOT_EVALUATE;
} else {
  const kit = join(import.meta.dirname, "..");
  // A hook can start below the ledger. Its input still carries the original cwd.
  let cwd = process.cwd();
  if (tool.category === "guard") {
    const root = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
    if (root.status === 0) cwd = root.stdout.replace(/\n$/, "");
  }
  const { status, signal, error } = spawnSync(process.execPath, [
    ...nodePermissions(tool.category, [cwd, kit]),
    join(import.meta.dirname, "tools", tool.name + extname(import.meta.filename)),
    ...args,
  ], { cwd, stdio: "inherit" });
  if (error || signal) console.error(`${CANNOT_EVALUATE_PREFIX} ${error?.message ?? signal}`);
  process.exitCode = status ?? (tool.category === "guard" ? 1 : CANNOT_EVALUATE);
}
// 試し
