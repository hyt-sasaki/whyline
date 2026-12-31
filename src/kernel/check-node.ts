import { fileURLToPath } from "node:url";
import { nodeVersionError } from "./node-version.ts";

export async function canStart(entry: "cli" | "guard" | "edit-feedback") {
  if (!nodeVersionError) return true;
  if (entry === "guard") {
    const { notifyBeforeTool } = await import("../external/agent-hook.ts");
    console.log(notifyBeforeTool(nodeVersionError));
  } else {
    const { CANNOT_EVALUATE, CANNOT_EVALUATE_PREFIX } = await import("./evaluability.ts");
    console.error(CANNOT_EVALUATE_PREFIX, nodeVersionError);
    process.exitCode = entry === "cli" ? CANNOT_EVALUATE : 1;
  }
  return false;
}

// Only the version check may run without the hook's permissions after Node rejects an option.
// Older Node.js versions have no import.meta.main.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (await canStart(process.argv[2] === "edit-feedback" ? "edit-feedback" : "guard")) {
    // The version was sufficient, so leave the original option error visible.
    process.exitCode = Number(process.env.WHYLINE_NODE_STATUS ?? 0);
  }
}
