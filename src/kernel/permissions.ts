import options from "./permissions.json" with { type: "json" };

// The packed guard and the CLI share the same read-only options. The warning includes a fresh PID.
const { permission, readRoot, child, quiet } = options.guard;
const readRoots = (roots: string[]) => [permission, ...roots.map((root) => readRoot + root)];
const readOnly = (roots: string[]) => [...readRoots(roots), child, quiet];

const permissions = {
  guard: readOnly,
  check: readOnly,
  derive: readOnly,
  generate: (roots: string[]) => [...readOnly(roots), `--allow-fs-write=${roots[0]}`],
  query: readOnly,
  effect: () => [permission],
  // Glue runs trusted project tests with their existing permissions, including temporary files and native addons.
  glue: () => [],
};

export type ToolMeta = { name: string; category: keyof typeof permissions };

export function nodePermissions(category: ToolMeta["category"] | "scan", roots: string[]): string[] {
  // Only the kit-owned scan process loads the native Oxc bindings.
  if (category === "scan") return [
    ...readRoots(roots), "--allow-addons", "--disable-warning=PERM0001", quiet,
  ];
  return permissions[category](roots);
}
