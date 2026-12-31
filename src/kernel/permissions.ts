import options from "./permissions.json" with { type: "json" };

// Like the packed hook, substitute only the trailing placeholder, never part of a path.
const readOnly = ([project, kit]: string[]) => options.guard.map((flag) =>
  flag.replace(/\{(project|kit)\}$/, (_, root: string) => root === "project" ? project : kit)
);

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
    "--permission", ...roots.map((root) => `--allow-fs-read=${root}`),
    "--allow-addons", "--disable-warning=PERM0001", "--disable-warning=PERM0002",
  ];
  return permissions[category](roots);
}
