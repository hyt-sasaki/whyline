import { statSync } from "node:fs";
import { relative, sep } from "node:path";
import { defineConfig } from "oxlint";

export default function layers(folders: string[]) {
  const paths = folders.map((folder) => {
    if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${folder} が見つかりません。oxlint.config.ts に指定したフォルダーを確認してください。`);
    }
    // [slug] などを glob のパターンにしない。
    return relative(".", folder).split(sep).join("/").replace(/[?*{}[\]]/g, "[$&]");
  });
  return defineConfig({
    options: { typeAware: true, respectEslintDisableDirectives: false },
    ignorePatterns: ["**/*", ...paths.map((path) => `!/${path}/**`)],
    overrides: paths.flatMap((path) => [
      {
        files: [`${path}/**`],
        rules: { "typescript/switch-exhaustiveness-check": "error" },
      },
      {
        files: [`${path}/{app,adapters}/**`],
        rules: { complexity: ["error", 2] },
      },
    ]),
  });
}
