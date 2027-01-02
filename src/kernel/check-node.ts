import { nodeVersionError } from "./node-version.ts";

export async function canStart(entry: "cli" | "guard" | "edit-feedback") {
  if (!nodeVersionError) return true;
  if (entry === "guard") {
    const { notifyBeforeTool } = await import("../external/agent-hook.ts");
    console.log(notifyBeforeTool(nodeVersionError));
  } else {
    const { CannotEvaluate } = await import("../external/cannot-evaluate.ts");
    const { reportStop } = await import("./evaluability.ts");
    const code = reportStop(new CannotEvaluate(nodeVersionError,
      "node --version で、使っている Node.js を確かめてください。古ければ mise use node@24 で新しくし、古くなければ mise install --force github:hyt-sasaki/whyline で whyline を入れ直してください。"));
    process.exitCode = entry === "cli" ? code : 1;
  }
  return false;
}
