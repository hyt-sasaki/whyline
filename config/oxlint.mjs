import { globSync } from "node:fs";
import { basename } from "node:path";
import { defineConfig } from "oxlint";

export default defineConfig({
  options: { typeAware: true, respectEslintDisableDirectives: false },
  rules: { "typescript/switch-exhaustiveness-check": "error" },
  // domain/ を持つモジュールの app と adapters だけに上限を設ける（DEC-7tgm）。
  overrides: globSync("src/*/domain/", { withFileTypes: true }).map(({ parentPath }) => {
    // [slug] などの名前を glob のパターンにしない。
    const name = basename(parentPath).replace(/[?*{}[\]]/g, "[$&]");
    return {
      files: [`src/${name}/{app,adapters}/**`],
      rules: { complexity: ["error", 2] },
    };
  }),
});
