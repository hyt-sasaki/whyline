import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { nodePermissions } from "./kernel/permissions.ts";
import type { ToolMeta } from "./kernel/permissions.ts";
import { meta } from "./tools/check.ts";

const tools = { check: meta } satisfies Record<string, ToolMeta>;
const [name, ...args] = process.argv.slice(2);
if (name !== tools.check.name) {
  console.error("Usage: whyline check [--base <ref>]");
  process.exitCode = 2;
} else {
  const kit = join(import.meta.dirname, "..");
  const { status, signal, error } = spawnSync(process.execPath, [
    ...nodePermissions(tools.check.category, [process.cwd(), kit]),
    join(import.meta.dirname, "tools", "check.ts"),
    ...args,
  ], { stdio: "inherit" });
  if (error || signal) console.error(`cannot evaluate: ${error?.message ?? signal}`);
  process.exitCode = status ?? 2;
}
