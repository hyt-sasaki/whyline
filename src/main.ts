#!/usr/bin/env node
import type { ToolMeta } from "./kernel/permissions.ts";

async function main([name, ...args]: string[]) {
  const { spawnSync } = await import("node:child_process");
  const path = await import("node:path");
  const { repositoryRoot } = await import("./external/git.ts");
  const { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } = await import("./kernel/evaluability.ts");
  const { nodePermissions } = await import("./kernel/permissions.ts");
  const modules = await Promise.all([
    import("./tools/check.ts"), import("./tools/guard.ts"), import("./tools/init.ts"),
    import("./tools/query.ts"), import("./tools/route.ts"), import("./tools/test.ts"),
  ]);
  const tools = modules.map(({ meta }) => meta) satisfies ToolMeta[];
  const tool = tools.find((entry) => entry.name === name);
  if (!tool) {
    console.error(CANNOT_EVALUATE_PREFIX, "Usage: whyline init | whyline check [--base <ref>] | whyline guard | whyline route [--base <ref>] | whyline query impact <ID> | whyline query roadmap | whyline test");
    return CANNOT_EVALUATE;
  }
  const kit = path.join(import.meta.dirname, "..");
  // A hook can start below the ledger. Its input still carries the original cwd.
  const cwd = tool.category === "guard" ? repositoryRoot() : process.cwd();
  const { status, signal, error } = spawnSync(process.execPath, [
    ...nodePermissions(tool.category, [cwd, kit]),
    path.join(import.meta.dirname, "tools", tool.name + path.extname(import.meta.filename)),
    ...args,
  ], { cwd, stdio: "inherit" });
  if (error || signal) console.error(`${CANNOT_EVALUATE_PREFIX} ${error?.message ?? signal}`);
  return status ?? (tool.category === "guard" ? 1 : CANNOT_EVALUATE);
}

// Older Node.js needs a direct-entry check before we can report its version.
async function isLegacyMain() {
  const entry = process.argv[1];
  if (!entry || process.execArgv.some((arg) => /^--(?:eval|print)(?:=|$)|^-[ep]/.test(arg))) return false;
  const { pathToFileURL } = await import("node:url");
  return import.meta.resolve(pathToFileURL(entry).href) === import.meta.url;
}

if (import.meta.main ?? await isLegacyMain()) {
  const args = process.argv.slice(2);
  const { canStart } = await import("./kernel/check-node.ts");
  if (await canStart(args[0] === "guard" ? "guard" : "cli")) process.exitCode = await main(args);
}
