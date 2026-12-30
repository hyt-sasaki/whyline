import { readFileSync } from "node:fs";
import { cruise, format } from "dependency-cruiser";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";
import { parseSync } from "oxc-parser";
import shared from "./config/dependency-cruiser.cjs";
import { gitOutput } from "./dev/external/git.ts";

const { options: sharedOptions } = await shared;
const excluded = /^(?:acceptance\/|\.agents\/|\.claude\/|dev\/.*\.test\.ts$)/;
const options = {
  ...sharedOptions,
  exclude: { path: excluded.source },
  // unbash など exports だけを持つパッケージも解決し、再公開と import を区別する。
  enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["node", "import", "require", "default"] },
};

// 外部を呼ぶ処理を集める途中も、例外は相手ごとに限る（#131）。末尾が / の場所だけ配下も含む。
const workflows = ".github/workflows/";
const exceptions = {
  "node:child_process": [
    "src/main.ts", "src/kernel/changes.ts", "src/tools/test.ts", "dev/", "apm/.apm/hooks/", "config/layers/",
    "fixtures/policy.test.ts", workflows + "required-checks.ts", workflows + "ruleset-apply.ts",
    workflows + "check-workflows.test.ts", workflows + "ruleset-apply.test.ts", workflows + "merge-route.ts",
  ],
  "node:module": ["src/kernel/changes.ts", "dev/deps-diff.ts"],
  unbash: ["src/kernel/changes.ts"],
  oxigraph: ["src/kernel/graph.ts", "src/tools/query.ts"],
  "oxc-parser": ["src/kernel/source-paths.ts", "dev/check-lint-comments.ts", ".dependency-cruiser.mjs"],
  "oxc-resolver": ["src/kernel/source-paths.ts"],
  marked: ["dev/"],
  "playwright-core": ["dev/check-browser.ts", "dev/dashboard/"],
  oxlint: ["oxlint.config.ts", "config/layers/oxlint.mjs"],
  "dependency-cruiser": [".dependency-cruiser.mjs", "config/dependency-cruiser.cjs"],
};
const external = "^(?:src|dev)/external/";
const packages = "(?:^|/)node_modules/";
const reexport = { name: "no-external-reexport", severity: "error" };
const reexportTarget = new RegExp(packages + "|^(?:node:)?(?:child_process|module)$");
const network = "^(?:node:)?(?:http2?|https|tls|net|dgram|dns|quic)(?:/|$)";
const undeclared = ["npm-no-pkg", "npm-unknown"];
const notImport = [...undeclared, "unknown", "export"];
const declare = "この読み込みを外し、新しいライブラリが必要なら先に package.json に加える PR を出す。";
const fix = "このファイルで直接使うのをやめ、src/ なら src/external/、dev/ なら dev/external/ の関数を使う。なければ足す。";
// 未宣言の依存と再公開は、場所によらず専用の規則だけで報告する。
const imports = Object.entries(exceptions).map(([name, places]) => ({
  name: "external-" + name.replace("node:", ""),
  severity: "error",
  comment: fix,
  from: { pathNot: [external, ...places.map(place => "^" + RegExp.escape(place) + (place.endsWith("/") ? "" : "$"))] },
  to: {
    path: name.startsWith("node:") ? "^(?:node:)?" + name.slice(5) + "$" : packages + RegExp.escape(name) + "/",
    dependencyTypesNot: notImport,
  },
}));
const ruleSet = {
  options,
  forbidden: [
    {
      name: "kernel-independence",
      severity: "error",
      comment: "この import を外し、共通の型や処理を src/kernel/ に移してください。",
      from: { path: "^src/kernel/" },
      to: { path: "^src/(tools/|main\\.ts$)" },
    },
    {
      name: "independent-tools",
      severity: "error",
      comment: "src/tools/ の別のツールへの import を外し、共通の処理を src/kernel/ に移してください。",
      from: { path: "^src/tools/" },
      to: { path: "^src/tools/" },
    },
    {
      name: "no-cycles",
      severity: "error",
      comment: "循環を作る import を外してください。共通部分を src/kernel/ の別のファイルに移し、必要な所から import してください。",
      from: { path: "^src/" },
      to: { path: "^src/", circular: true },
    },
    // 保守性（CHAR-2dda）を守る。循環があれば共通部分を別のファイルに分け、例外は足さない。
    // dev/ のツールを別のパッケージに分け、パッケージ間で循環を作れなくなったら、この規則を外す。
    {
      name: "no-dev-cycles",
      severity: "error",
      comment: "循環を作る import を外し、共通部分を dev/ の別のファイルに分けてください。規則に例外を足さないでください。",
      from: { path: "^dev/" },
      to: { path: "^dev/", circular: true },
    },
    ...imports,
    {
      name: "other-packages",
      severity: "error",
      comment: fix,
      from: { pathNot: external },
      to: { path: packages, pathNot: imports.map(rule => rule.to.path), dependencyTypesNot: notImport },
    },
    {
      ...reexport,
      comment: "そのまま再公開するのをやめ、src/ なら src/external/、dev/ なら dev/external/ に用途に合った関数を作って公開する。",
      from: {},
      to: { path: reexportTarget.source, dependencyTypes: ["export"], dependencyTypesNot: undeclared },
    },
    {
      name: "no-undeclared-package",
      severity: "error",
      comment: declare,
      from: {},
      to: { dependencyTypes: undeclared },
    },
    {
      // 解決できたパッケージのパスはリンク先の ../ で始まることもある。相対パスを除くのは未解決のときだけ。
      name: "no-unresolved-package",
      severity: "error",
      comment: declare,
      from: {},
      to: { dependencyTypes: ["unknown"], pathNot: ["^(?:\\.{1,2}/|/|#)", network] },
    },
    {
      name: "no-network",
      severity: "error",
      comment: "ここでの通信をやめ、先に通信する場所を決める PR を出す。",
      from: {},
      to: { path: network },
    },
  ],
};

export default ruleSet;

// 同じ相手の import と export … from があると、dependency-cruiser は import だけを残す。
// 許可された import に限って再公開の有無を補う。export { name } は Oxlint が調べる。
function checkCombinedExports({ modules, summary }) {
  for (const { source, dependencies } of modules) {
    const allowed = dependencies.filter(d => d.valid && d.dependencyTypes.includes("import") && reexportTarget.test(d.resolved));
    if (!allowed.length) continue;
    const { program } = parseSync(source, readFileSync(source, "utf8"));
    for (const node of program.body) {
      if (node.type !== "ExportAllDeclaration" && node.type !== "ExportNamedDeclaration") continue;
      const match = allowed.find(d => d.module === node.source?.value);
      if (!match || summary.violations.some(v => v.from === source && v.to === match.resolved)) continue;
      match.valid = false;
      match.rules = [reexport];
    }
  }
}

export async function check() {
  // ファイルを直接渡すと、解析の起点には exclude と doNotFollow が適用されない。
  const skip = new RegExp(options.doNotFollow.path);
  const files = gitOutput(["ls-files", "-z"], { timeout: 15_000 }).split("\0")
    .filter(file => /\.[cm]?[jt]sx?$/.test(file) && !excluded.test(file) && !skip.test(file));
  if (!files.length) throw new Error("解析したモジュールが 0 件です。git ls-files と除外条件を確認してください。");
  const tsConfig = extractTSConfig(options.tsConfig.fileName);
  const { output } = await cruise(files, { ruleSet, validate: true }, {}, { tsConfig });
  for (const root of ["src", "dev"]) {
    // import 先として名前だけ載ったファイルは解析件数に含めない。
    if (!output.modules.some(({ source, followable }) => followable !== false && source.startsWith(`${root}/`))) {
      throw new Error(`解析したモジュールが 0 件です。${root}/ と解析の設定を確認してください。`);
    }
  }
  checkCombinedExports(output);
  return format(output, { outputType: "err-long" });
}

if (import.meta.main) {
  const { output, exitCode } = await check();
  process.stdout.write(output);
  // CLI の終了コードは違反数なので、256 件で 0 に戻る。
  process.exitCode = exitCode === 0 ? 0 : 1;
}
