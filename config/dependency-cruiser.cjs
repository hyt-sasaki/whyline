const { globSync, statSync } = require("node:fs");

function moduleRules({ name }) {
  const root = `^src/${RegExp.escape(name)}/`;
  const entry = `${root}index\\.ts$`;
  const rules = [{
    name: `外からは src/${name}/index.ts を import する`,
    severity: "error",
    comment: `必要なものを src/${name}/index.ts で公開し、外からはそのファイルを import してください。`,
    from: { pathNot: root },
    to: { path: root, pathNot: entry },
  }];

  // フレームワークの app/ と区別する（DEC-7tgm）。
  if (statSync(`src/${name}/domain`, { throwIfNoEntry: false })?.isDirectory()) {
    rules.push({
      name: `src/${name}/domain/ の中だけを import する`,
      severity: "error",
      comment: `入出力は src/${name}/adapters/ に移し、domain の関数には値を渡してください。`,
      from: { path: `${root}domain/` },
      to: { pathNot: `${root}domain/` },
    }, {
      name: `${name} の app から adapters と自分の index.ts への import を外す`,
      severity: "error",
      comment: `src/${name}/app/ に必要な型を置き、adapters の実装は入口から渡してください。自分の index.ts を経由せず、app や domain のファイルを直接 import してください。`,
      from: { path: `${root}app/` },
      to: { path: [`${root}adapters/`, entry] },
    });
  }
  return rules;
}

// TypeScript が読めなくても dependency-cruiser は 0 件のまま成功する。
// インストール済みの版だけでなく、解析に使えるかを本体に問い合わせる。
module.exports = import("dependency-cruiser").then(({ getAvailableTranspilers }) => {
  const ts = getAvailableTranspilers().find(({ name }) => name === "typescript");
  if (!ts?.available || !ts.currentVersion.startsWith("typescript@7.")) {
    throw new Error("TypeScript を解析できません。npm install -D --save-exact typescript@7.1.2 を実行してください。");
  }
  return {
    options: {
      tsPreCompilationDeps: true,
      // deps:diff では一時フォルダーから実体へリンクしている。
      doNotFollow: { path: "(^|/)node_modules/" },
      tsConfig: { fileName: "tsconfig.json" },
    },
    forbidden: [
      {
        name: "循環する import を外す",
        severity: "error",
        comment: "循環するファイルの共通部分を別のファイルに移し、両方からそのファイルを import してください。",
        from: { path: "^src/" },
        to: { path: "^src/", circular: true },
      },
      ...globSync("src/*/", { withFileTypes: true }).flatMap(moduleRules),
    ],
  };
});
