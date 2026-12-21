const permissions = {
  init: ([project, kit]: string[]) => [
    "--permission", `--allow-fs-read=${kit}`, `--allow-fs-read=${project}`, `--allow-fs-write=${project}`,
  ],
  query: (roots: string[]) => permissions.check(roots),
  // Acceptance tests already run as project code in the existing Node test task.
  test: () => [],
  // Only the kit-owned scan process loads the native Oxc bindings.
  scan: (roots: string[]) => [
    "--permission", ...roots.map((root) => `--allow-fs-read=${root}`), "--allow-addons",
    "--disable-warning=PERM0001", "--disable-warning=PERM0002",
  ],
  check: (roots: string[]) => [
    "--permission", ...roots.map((root) => `--allow-fs-read=${root}`), "--allow-child-process",
    // This permission warning includes a different PID per run; check output must be reproducible.
    "--disable-warning=PERM0002",
  ],
};

export type ToolMeta = { name: string; category: keyof typeof permissions };

export function nodePermissions(category: ToolMeta["category"], roots: string[]): string[] {
  return permissions[category](roots);
}
