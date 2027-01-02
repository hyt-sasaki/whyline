import { cpSync, mkdtempDisposableSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const skip = new Set(["dist", ".git", ".cache", "node_modules", "apm_modules"]);

/**
 * npm pack の prepack は dist/ を書き直す。リポジトリの dist/ を同時に動くほかのテストが読むので、
 * dist/ を除いたコピーを作り、その中で固める。手元の変更も含む。使い終えたら消す（using）。
 */
export function copyForPack(root: string) {
  const copy = mkdtempDisposableSync(join(tmpdir(), "whyline-pack-"));
  cpSync(root, copy.path, {
    recursive: true, verbatimSymlinks: true,
    filter: (file) => !skip.has(relative(root, file)),
  });
  symlinkSync(join(root, "node_modules"), join(copy.path, "node_modules"), "junction");
  return copy;
}
