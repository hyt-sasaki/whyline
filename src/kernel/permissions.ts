const readOnly = (roots: string[]) => [
  "--permission", ...roots.map((root) => `--allow-fs-read=${root}`), "--allow-child-process",
  // This permission warning includes a different PID per run; output must be reproducible.
  "--disable-warning=PERM0002",
];

const permissions = {
  init: ([project, kit]: string[]) => [
    "--permission", `--allow-fs-read=${kit}`, `--allow-fs-read=${project}`, `--allow-fs-write=${project}`,
  ],
  // Acceptance tests already run as project code in the existing Node test task.
  test: () => [],
  check: readOnly,
  query: readOnly,
};

export type ToolMeta = { name: string; category: keyof typeof permissions };

export function nodePermissions(category: ToolMeta["category"], roots: string[]): string[] {
  return permissions[category](roots);
}
