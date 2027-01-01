import { mkdirSync, mkdtempDisposableSync, readdirSync, renameSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/**
 * sandbox() が npm で入れた CLI を、mise が配布ファイルを展開したときと同じ置き方に移す。依存も CLI のフォルダーの中に入る。
 * root は入れた CLI の場所で、使い終えたら消す（using）。env を足すと、mise は公開したファイルを取りに行かず、PATH の whyline を使う。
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
  return { root, env: fromPath(join(root, "bin")), [Symbol.dispose]: () => temp.remove() };
}

/** 公開したファイルの代わりに、bin の whyline を使わせる環境変数。 */
export const fromPath = (bin: string, path = process.env.PATH) => ({
  PATH: [bin, path].join(delimiter), MISE_DISABLE_TOOLS: "github:hyt-sasaki/whyline",
});
