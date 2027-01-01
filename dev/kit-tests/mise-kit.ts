import { mkdirSync, readdirSync, renameSync, symlinkSync } from "node:fs";
import { delimiter, join } from "node:path";
import { tempDir } from "../../test-support/run.ts";

/**
 * sandbox() が npm で入れた CLI を、mise が配布ファイルを展開したときと同じ置き方に移す。依存も CLI のフォルダーの中に入る。
 * root は入れた CLI の場所。env を足すと、mise は公開したファイルを取りに行かず、PATH の whyline を使う。
 */
export function moveToMise(project: string) {
  const root = join(tempDir("kit"), "whyline");
  const modules = join(project, "node_modules");
  renameSync(join(modules, "@whyline/kit"), root);
  for (const name of readdirSync(modules)) {
    if (name.startsWith(".") || name === "@whyline") continue;
    mkdirSync(join(root, "node_modules"), { recursive: true });
    renameSync(join(modules, name), join(root, "node_modules", name));
  }
  mkdirSync(join(root, "bin"));
  symlinkSync("../dist/main.js", join(root, "bin/whyline"));
  return { root, env: fromPath(join(root, "bin")) };
}

/** 公開したファイルの代わりに、bin の whyline を使わせる環境変数。 */
export const fromPath = (bin: string, path = process.env.PATH) => ({
  PATH: [bin, path].join(delimiter), MISE_DISABLE_TOOLS: "github:hyt-sasaki/whyline",
});
