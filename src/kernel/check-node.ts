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
