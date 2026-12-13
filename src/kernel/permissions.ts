export type ToolMeta = { name: string; category: "read" };

export function nodePermissions(category: ToolMeta["category"], roots: string[]): string[] {
  switch (category) {
    case "read":
      return ["--permission", ...roots.map((root) => `--allow-fs-read=${root}`), "--allow-child-process"];
  }
}
