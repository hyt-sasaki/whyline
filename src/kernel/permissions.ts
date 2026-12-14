const permissions = {
  check: (roots: string[]) => [
    "--permission", ...roots.map((root) => `--allow-fs-read=${root}`), "--allow-child-process",
  ],
};

export type ToolMeta = { name: string; category: keyof typeof permissions };

export function nodePermissions(category: ToolMeta["category"], roots: string[]): string[] {
  return permissions[category](roots);
}
