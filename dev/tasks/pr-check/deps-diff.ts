import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { extractArchive, gitOutput } from "../../modules/external/git.ts";

const kit = join(import.meta.dirname, "../../..");
const cli = join(kit, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs");
const config = join(kit, "apm/config/dependency-cruiser.mts");
export type Edge = readonly [from: string, to: string];
export type DependencyDiff = {
  nodes: { id: string; label: string; group: string }[];
  edges: { from: string; to: string; change: "added" | "removed" | "unchanged" }[];
};
type Module = { source: string; dependencies: { resolved: string }[] };
const key = (edge: Edge) => JSON.stringify(edge);
const byKey = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) => a < b ? -1 : a > b ? 1 : 0;

function inspect(ref: string): Edge[] {
  const commit = gitOutput(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).trim();
  const dir = mkdtempSync(join(tmpdir(), "whyline-deps-"));
  try {
    // tsconfig.json の継承元の場所はコミットで違うので、リポジトリにあるものをすべて取り出す。
    const tsconfigs = gitOutput(["ls-tree", "-r", "--name-only", commit]).split("\n").filter((path) => basename(path) === "tsconfig.json");
    extractArchive(commit, ["src", "package.json", ...tsconfigs], dir);
    symlinkSync(join(kit, "node_modules"), join(dir, "node_modules"), "dir");
    const result = JSON.parse(execFileSync(process.execPath,
      [cli, "--config", config, "--output-type", "json", "src"], {
        cwd: dir, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
      })) as { modules: Module[] };
    const modules = result.modules.filter(({ source }) => source.startsWith("src/"));
    if (modules.length === 0) throw new Error(ref + ": 解析したモジュールが 0 件です");
    const edges = modules.flatMap(({ source, dependencies }) => dependencies.map(({ resolved }): Edge => [source, resolved]));
    return [...new Map(edges.map((edge) => [key(edge), edge])).entries()].sort(byKey).map(([, edge]) => edge);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function dependencyId(path: string): string {
  if (isBuiltin(path)) return path.startsWith("node:") ? path : "node:" + path;
  const marker = "node_modules/";
  const index = path.lastIndexOf("/" + marker);
  const packagePath = path.startsWith(marker) ? path.slice(marker.length)
    : index >= 0 ? path.slice(index + marker.length + 1) : undefined;
  return packagePath ?? path;
}

function shortPackageName(id: string): string {
  return id.split("/").slice(0, id.startsWith("@") ? 2 : 1).join("/");
}

function dependencyLabel(path: string): string {
  const id = dependencyId(path);
  return id === path || id.startsWith("node:") ? id : shortPackageName(id);
}

const local = (path: string) => path.startsWith("src/");
const groupOf = (node: string) => local(node)
  ? node.slice(0, node.lastIndexOf("/"))
  : node.startsWith("node:") ? "Node.js 組み込み" : "パッケージ";

function jsonDiagram(base: Edge[], head: Edge[]): DependencyDiff {
  const normalized = (edges: Edge[]) => new Map(edges.map(([from, to]) => {
    const edge: Edge = [from, dependencyId(to)];
    return [key(edge), edge];
  }));
  const before = normalized(base);
  const after = normalized(head);
  const both = [...new Map([...before, ...after])].sort(byKey);
  const touched = new Set(both.filter(([id]) => before.has(id) !== after.has(id)).flatMap(([, edge]) => edge));
  const edges: DependencyDiff["edges"] = [];
  for (const [id, [from, to]] of both) {
    const change = !before.has(id) ? "added" : !after.has(id) ? "removed" : "unchanged";
    if (change !== "unchanged" || (local(from) && local(to) && (touched.has(from) || touched.has(to)))) {
      edges.push({ from, to, change });
    }
  }
  const nodes = [...new Set(edges.flatMap(({ from, to }) => [from, to]))].sort().map((id) => ({ id, label: local(id) || id.startsWith("node:") ? id : shortPackageName(id), group: groupOf(id) }));
  return { nodes, edges };
}

function diagram(edges: Edge[], changed: Set<string>, touched: Set<string>, color: string): string {
  const relevant = new Map<string, { edge: Edge; changed: boolean }>();
  for (const edge of edges) {
    const [a, b] = edge;
    const changedHere = changed.has(key(edge));
    if (!changedHere && !(local(a) && local(b) && (touched.has(a) || touched.has(b)))) continue;
    const labeled: Edge = [dependencyLabel(a), dependencyLabel(b)];
    const labelKey = key(labeled);
    relevant.set(labelKey, { edge: labeled, changed: changedHere || (relevant.get(labelKey)?.changed ?? false) });
  }
  const shown = [...relevant].sort(byKey).map(([, value]) => value);
  const nodes = [...new Set([...touched].filter(local).concat(shown.flatMap(({ edge }) => [...edge])))].sort();
  const ids = new Map(nodes.map((node, index) => [node, "n" + index]));
  const escape = (label: string) => label.replace(/[&"<>\x00-\x1f]/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const groups = Map.groupBy(nodes, groupOf);
  const labels = [...groups].sort(byKey).flatMap(([group, members], index) => [
    '  subgraph g' + index + '["' + escape(group) + '"]',
    ...members.map((node) => "    " + ids.get(node) + '["' + escape(node) + '"]'),
    "  end",
  ]);
  const links = shown.map(({ edge: [a, b] }) => "  " + ids.get(a) + " --> " + ids.get(b));
  const styles = shown.flatMap(({ changed }, index) => changed ?
    ["  linkStyle " + index + " stroke:" + color + ",stroke-width:3px"] : []);
  return ["\x60\x60\x60mermaid", "flowchart LR", ...labels, ...links, ...styles, "\x60\x60\x60"].join("\n");
}

export function formatDiff(base: Edge[], head: Edge[], format?: "--json"): string {
  if (format === "--json") return JSON.stringify(jsonDiagram(base, head), null, 2);
  const baseKeys = new Set(base.map(key));
  const headKeys = new Set(head.map(key));
  const added = head.filter((edge) => !baseKeys.has(key(edge)));
  const removed = base.filter((edge) => !headKeys.has(key(edge)));
  const touched = new Set([...added, ...removed].flat());
  if (!touched.size) return "依存の変化なし";
  const list = (edges: Edge[]) => edges.length ? edges.map(([a, b]) => a + " → " + dependencyLabel(b)).sort().join("\n") : "なし";
  return [
    "増えた依存\n" + list(added), "消えた依存\n" + list(removed),
    "変更前\n" + diagram(base, new Set(removed.map(key)), touched, "#b91c1c"),
    "変更後\n" + diagram(head, new Set(added.map(key)), touched, "#15803d"),
  ].join("\n\n");
}

if (import.meta.main) {
  try {
    const [baseRef, headRef, format, ...extra] = process.argv.slice(2);
    if (!baseRef || !headRef || (format !== undefined && format !== "--json") || extra.length) {
      throw new Error("使い方: mise run deps:diff -- <base> <head> [--json]");
    }
    console.log(formatDiff(inspect(baseRef), inspect(headRef), format));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
