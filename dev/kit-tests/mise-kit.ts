import { mkdirSync, mkdtempDisposableSync, readdirSync, renameSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * sandbox() が npm で入れた CLI を、mise が配布ファイルを展開したときと同じ置き方に移す。依存も CLI のフォルダーの中に入る。
 * root は入れた CLI の場所で、使い終えたら消す（using）。bin を PATH に足して使う。
 */
export function moveToMise(project: string) {
  const temp = mkdtempDisposableSync(join(tmpdir(), "whyline-mise-"));
  const root = join(temp.path, "whyline");
  const modules = join(project, "node_modules");
  renameSync(join(modules, "@whyline/kit"), root);
  for (const name of readdirSync(modules)) {
    if (name.startsWith(".") || name === "@whyline") continue;
    mkdirSync(join(root, "node_modules"), { recursive: true });
    renameSync(join(modules, name), join(root, "node_modules", name));
  }
  mkdirSync(join(root, "bin"));
  symlinkSync("../dist/main.js", join(root, "bin/whyline"));
  return { root, bin: join(root, "bin"), [Symbol.dispose]: () => temp.remove() };
}
