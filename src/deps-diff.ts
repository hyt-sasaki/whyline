import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const kit = join(import.meta.dirname, "..");
const config = join(kit, "config/dependency-cruiser.cjs");
type Edge = readonly [from: string, to: string];
type Module = { source: string; dependencies: { resolved: string }[] };
const key = ([a, b]: Edge) => JSON.stringify([a, b]);

function inspect(ref: string): Edge[] {
  const commit = execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], { encoding: "utf8" }).trim();
  const dir = mkdtempSync(join(tmpdir(), "whyline-deps-"));
  try {
    const archive = execFileSync("git", ["archive", commit, "src", "tsconfig.json", "package.json"], { maxBuffer: 32 * 1024 * 1024 });
    execFileSync("tar", ["-xf", "-"], { cwd: dir, input: archive });
    symlinkSync(join(kit, "node_modules"), join(dir, "node_modules"), "dir");
    const result = JSON.parse(execFileSync(process.execPath,
      [import.meta.filename, "--cruise", "--config", config, "--output-type", "json", "src"], {
        cwd: dir, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
      })) as { modules: Module[] };
    const modules = result.modules.filter(({ source }) => source.startsWith("src/"));
    if (modules.length === 0) throw new Error(ref + ": 解析したモジュールが 0 件です");
    const edges = modules.flatMap(({ source, dependencies }) => dependencies.map(({ resolved }): Edge => [source, resolved]));
    return [...new Map(edges.map((edge) => [key(edge), edge])).entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, edge]) => edge);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function diagram(edges: Edge[], changed: Set<string>, touched: Set<string>, color: string): string {
  const relevant = edges.filter(([a, b]) => touched.has(a) || touched.has(b));
  const nodes = [...new Set([...touched, ...relevant.flat()])].sort();
  const ids = new Map(nodes.map((node, index) => [node, "n" + index]));
  const labels = nodes.map((node) => "  " + ids.get(node) + '["' + node.replace(/[&"<>\x00-\x1f]/g, (c) => "&#" + c.charCodeAt(0) + ";") + '"]');
  const links = relevant.map(([a, b]) => "  " + ids.get(a) + " --> " + ids.get(b));
  const styles = relevant.flatMap((edge, index) => changed.has(key(edge)) ?
    ["  linkStyle " + index + " stroke:" + color + ",stroke-width:3px"] : []);
  return ["\x60\x60\x60mermaid", "flowchart LR", ...labels, ...links, ...styles, "\x60\x60\x60"].join("\n");
}

if (process.argv[2] === "--cruise") {
  // Cruiser 18.9.1 expects TypeScript 7's AST API from 7.1 or later. Keep the
  // compiler used by the kit unchanged; only this subprocess uses the fallback parser.
  const resolve = createRequire(import.meta.url).resolve;
  const fallback = resolve("typescript-for-deps");
  const manifest = resolve("typescript-for-deps/package.json");
  registerHooks({
    resolve(specifier, context, next) {
      return next(specifier === "typescript" ? fallback : specifier === "typescript/package.json" ? manifest : specifier, context);
    },
  });
  const cli = join(kit, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs");
  process.argv.splice(1, 2, cli);
  await import(pathToFileURL(cli).href);
} else try {
  const refs = process.argv.slice(2);
  if (refs.length !== 2) throw new Error("使い方: mise run deps:diff -- <base> <head>");
  const [base, head] = refs.map(inspect);
  const baseKeys = new Set(base.map(key));
  const headKeys = new Set(head.map(key));
  const added = head.filter((edge) => !baseKeys.has(key(edge)));
  const removed = base.filter((edge) => !headKeys.has(key(edge)));
  const touched = new Set([...added, ...removed].flat());
  if (!touched.size) console.log("依存の変化なし");
  else {
    const list = (edges: Edge[]) => edges.length ? edges.map(([a, b]) => a + " → " + b).join("\n") : "なし";
    console.log("増えた依存\n" + list(added) + "\n\n消えた依存\n" + list(removed));
    console.log("\n変更前\n" + diagram(base, new Set(removed.map(key)), touched, "#b91c1c"));
    console.log("\n変更後\n" + diagram(head, new Set(added.map(key)), touched, "#15803d"));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
