import { canStart } from "../kernel/check-node.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "guard", category: "guard", usage: "whyline guard" } as const satisfies ToolMeta;
if (await canStart("guard") && import.meta.main) {
  const { useHookProject } = await import("../external/git.ts");
  const { runGuard } = await import("../kernel/guard.ts");
  useHookProject();
  await runGuard();
}
