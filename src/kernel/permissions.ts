const readRoots = (roots: string[]) => ["--permission", ...roots.map((root) => `--allow-fs-read=${root}`)];
const readOnly = (roots: string[]) => [
  ...readRoots(roots), "--allow-child-process",
  // This permission warning includes a different PID per run; check output must be reproducible.
  "--disable-warning=PERM0002",
];

const permissions = {
  guard: readOnly,
  check: readOnly,
  derive: readOnly,
  generate: (roots: string[]) => [...readOnly(roots), `--allow-fs-write=${roots[0]}`],
  query: readOnly,
  effect: () => ["--permission"],
  // Glue runs trusted project tests with their existing permissions, including temporary files and native addons.
  glue: () => [],
};

export type ToolMeta = { name: string; category: keyof typeof permissions };

export function nodePermissions(category: ToolMeta["category"] | "scan", roots: string[]): string[] {
  // Only the kit-owned scan process loads the native Oxc bindings.
  if (category === "scan") return [
    ...readRoots(roots), "--allow-addons", "--disable-warning=PERM0001", "--disable-warning=PERM0002",
  ];
  return permissions[category](roots);
}
