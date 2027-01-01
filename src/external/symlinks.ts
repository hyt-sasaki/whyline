import { spawnSync } from "node:child_process";
import { lstatSync, readlinkSync } from "node:fs";
import { dirname, isAbsolute, join, parse, sep } from "node:path";

function linkTarget(root: string, path: string): string | undefined {
  // Git gives us the physical root. Its ancestors cannot be links.
  if (path === sep || path === root || root.startsWith(path + sep)) return;
  if (path.startsWith(root + sep)) {
    try {
      return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ? readlinkSync(path) : undefined;
    } catch (error) {
      // A long text with a slash, such as a commit message, cannot name a file either.
      if (error instanceof Error && "code" in error && error.code === "ENAMETOOLONG") return;
      throw error;
    }
  }
  // An alias of the repository (or an ancestor such as /tmp) is outside Node's read grant.
  // Ask only for the link text. The absolute path is a single argument, never shell input.
  const link = spawnSync("readlink", [path], { encoding: "utf8" });
  if (link.error) throw link.error;
  if (link.status === 0) return link.stdout.replace(/\n$/, "");
  if (link.status !== 1) throw new Error(link.stderr.trim() || "readlink failed");
}

// Resolve each link before the next "..", including links to files that do not exist yet.
export function physicalPath(cwd: string, path: string, targets = new Map<string, string | undefined>(), links = 0): string {
  if (!path || !isAbsolute(cwd)) throw new Error("missing path or cwd");
  const root = process.cwd();
  const absolute = isAbsolute(path) ? path : cwd + sep + path;
  let current = parse(absolute).root;
  const parts = absolute.slice(current.length).split(sep);
  for (const [i, part] of parts.entries()) {
    current = join(current, part);
    // A non-link is a result too: don't spawn readlink again for a shared parent.
    if (!targets.has(current)) targets.set(current, linkTarget(root, current));
    const target = targets.get(current);
    if (!target) continue;
    if (links >= 40) throw new Error(`too many symbolic links: ${path}`);
    return physicalPath(dirname(current), [target, ...parts.slice(i + 1)].join(sep), targets, links + 1);
  }
  return current;
}
