#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { extname, join } from "node:path";
import { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } from "./kernel/evaluability.ts";
import { nodePermissions } from "./kernel/permissions.ts";
import type { ToolMeta } from "./kernel/permissions.ts";
import { meta as check } from "./tools/check.ts";
import { meta as init } from "./tools/init.ts";

const tools = { check, init } satisfies Record<string, ToolMeta>;
const [name, ...args] = process.argv.slice(2);
if (name !== "check" && name !== "init") {
  console.error("Usage: whyline init | whyline check [--base <ref>]");
  process.exitCode = CANNOT_EVALUATE;
} else {
  const kit = join(import.meta.dirname, "..");
  const tool = tools[name];
  const { status, signal, error } = spawnSync(process.execPath, [
    // This warning describes check’s configured permissions and includes a different PID on every run.
    ...(name === "check" ? ["--disable-warning=PERM0002"] : []),
    ...nodePermissions(tool.category, [process.cwd(), kit]),
    join(import.meta.dirname, "tools", tool.name + extname(import.meta.filename)),
    ...args,
  ], { stdio: "inherit" });
  if (error || signal) console.error(`${CANNOT_EVALUATE_PREFIX} ${error?.message ?? signal}`);
  process.exitCode = status ?? CANNOT_EVALUATE;
}
