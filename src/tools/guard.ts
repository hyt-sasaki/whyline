import { useHookProject } from "../external/git.ts";
import { runGuard } from "../kernel/guard.ts";
import type { ToolMeta } from "../kernel/permissions.ts";

export const meta = { name: "guard", category: "guard" } as const satisfies ToolMeta;
if (import.meta.main) {
  useHookProject();
  await runGuard();
}
