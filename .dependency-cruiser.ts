import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { cruise, format, type DependencyType, type ICruiseResult, type IConfiguration, type IFlattenedRuleSet, type IRegularForbiddenRuleType } from "dependency-cruiser";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";
import { parseSync } from "oxc-parser";
import shared from "./apm/config/dependency-cruiser.mts";
import { gitOutput } from "./dev/modules/external/git.ts";
import { eitherExternal, noNetwork, useExternal } from "./dev/modules/external/partners.ts";

const { options: sharedOptions } = shared;
// fixtures/project/ と scenarios/ は利用者のリポジトリのサンプルなので、whyline 自身の規則を当てない。
const excluded = /^(?:\.agents\/|\.claude\/|fixtures\/project\/|scenarios\/)/;
const options = {
  ...sharedOptions,
  exclude: { path: excluded.source },
  // unbash など exports だけを持つパッケージも解決し、再公開と import を区別する。
  enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["node", "import", "require", "default"] },
};

// 外部を呼ぶ処理を集める途中も、例外は相手ごとに限る（#131）。末尾が / の場所だけ配下も含む。
const workflows = ".github/workflows/";
// 配る解説スキルのコマンド。1 つだけで入るので、src/ も dev/ も使わない（DEC-8zps）。
const explainer = "apm/.apm/skills/whyline-explainer/scripts/";
const exceptions = {
  "node:child_process": [
    "src/main.ts", "src/kernel/changes.ts", "src/tools/test.ts", "dev/", "apm/.apm/hooks/", explainer, "apm/config/layers/",
    "fixtures/id-body.test.ts", "fixtures/policy.test.ts", workflows + "required-checks.ts", workflows + "ruleset-apply.ts",
    workflows + "check-workflows.test.ts", workflows + "ruleset-apply.test.ts",
  ],
  "node:module": ["dev/tasks/pr-check/deps-diff.ts"],
  oxigraph: ["src/kernel/graph.ts", "src/tools/query.ts"],
  "oxc-parser": ["src/kernel/source-paths.ts", explainer, "dev/tasks/lint/check-lint-comments.ts", ".dependency-cruiser.ts"],
  "oxc-resolver": ["src/kernel/source-paths.ts", explainer],
  marked: ["dev/"],
  "playwright-core": ["dev/tasks/dashboard/", explainer],
  oxlint: ["oxlint.config.ts", "apm/config/layers/oxlint.mts"],
  "dependency-cruiser": [".dependency-cruiser.ts", "apm/config/dependency-cruiser.mts", "apm/config/layers/dependency-cruiser.mts"],
};
// src/ で Node.js の機能を使う場所を増やさない（#131）。src/external/ の中では使ってよい。
const nodeExceptions = {
  fs: [
    "src/kernel/graph.ts", "src/kernel/guard.ts", "src/kernel/ledger-files.ts", "src/kernel/node-version.ts",
    "src/kernel/paths.ts", "src/kernel/source-paths.ts",
    "src/tools/check.ts", "src/tools/init.ts", "src/tools/query.ts", "src/tools/test.ts",
  ],
  os: ["src/kernel/changes.ts", "src/tools/test.ts"],
  crypto: ["src/kernel/changes.ts"],
  "test/reporters": ["src/tools/test.ts"],
};
const at = (places: string[]) => places.map(place => "^" + RegExp.escape(place) + (place.endsWith("/") ? "" : "$"));
// 場所ごとに、使ってよい相手を並べる（#535）。どちらも配下を含み、配下が別の行にあればその行に従う。一覧にない組はすべて落とす。
const directions: Record<string, string[]> = {
  "src/external/": [],
  "src/kernel/": ["src/external/"],
  "src/tools/": ["src/kernel/", "src/external/"],
  "src/": ["src/"],
  "apm/config/": [],
  "apm/": [],
  [explainer]: [],
  [workflows]: [],
  "dev/modules/external/": [],
  "dev/modules/": ["dev/modules/external/", "src/kernel/", workflows, explainer + "public.ts"],
  "dev/tasks/": ["dev/modules/", "src/kernel/", workflows, explainer + "public.ts"],
  "dev/kit-tests/": ["dev/modules/", "dev/tasks/kit/", "src/", explainer],
  "fixtures/": ["src/kernel/"],
  "acceptance/": ["test-support/", "dev/modules/", "src/"],
  "test-support/": [],
};
const testFile = "\\.test\\.ts$";
const toTasks = "^dev/tasks/";
const move = "両方で使う処理は、どちらからも使える場所に移す。";
const directionRules = Object.entries(directions).map(([place, allowed]): IRegularForbiddenRuleType => {
  const inside = Object.keys(directions).filter(other => other !== place && other.startsWith(place));
  const own = "^" + RegExp.escape(place) + (inside.length ? "(?!" + inside.map(other => RegExp.escape(other.slice(place.length))).join("|") + ")" : "");
  return {
    name: "from-" + place,
    severity: "error",
    comment: `${place} から使ってよいのは${allowed.length ? " " + allowed.join("、") : "同じ場所の中だけ"}。${move}`,
    from: { path: own },
    // ルート直下の設定ファイルは対象にしない。*.test.ts は no-test-import が調べる。
    to: { path: "/", pathNot: [own, ...at(allowed), testFile, ...(place.startsWith("dev/") ? ["^test-support/"] : []), ...(/^(?:dev|acceptance|\.github)\//.test(place) ? [toTasks] : [])], dependencyTypes: ["local"] },
  };
});
// dev/ は、知識を受け持つ dev/modules/ と、コマンドごとの dev/tasks/ に分ける（#684）。テストにも当てる。
// from には、使う側と、その側が使ってよい相手を並べる。$1 は、使う側の ( ) に当たったフォルダー名。
const devRule = (name: string, comment: string, to: { path: string; pathNot: string[] }, from: Record<string, string[]>) =>
  Object.entries(from).map(([path, allowed]): IRegularForbiddenRuleType => ({
    name, severity: "error", comment, from: { path }, to: { path: to.path, pathNot: [...to.pathNot, ...allowed, testFile] },
  }));
const devRules = [
  ...devRule("modules-public",
    "相手のフォルダーの public.ts から import する。書かれていなければ、そのフォルダーが受け持つ知識かを確認してから public.ts に足す。",
    { path: "^dev/modules/(?!external/|github/)", pathNot: ["/public\\.ts$"] },
    { "^dev/modules/(?!external/)([^/]+)": ["^dev/modules/$1/"], "^dev/(?!modules/)": [], "^(?:acceptance/|[^/]+$)": [] }),
  ...devRule("modules-no-tasks", "使う処理を、その知識を受け持つ dev/modules/ のフォルダーへ移す。",
    { path: toTasks, pathNot: [] }, { "^dev/modules/": [] }),
  ...devRule("tasks-own-folder", "ほかでも使う処理を、その知識を受け持つ dev/modules/ のフォルダーへ移す。",
    { path: toTasks, pathNot: [] }, {
      "^dev/tasks/([^/]+)": ["^dev/tasks/$1/"], "^dev/kit-tests/": ["^dev/tasks/kit/"],
      "^(?:acceptance/|\\.github/workflows/|[^/]+$)": [],
    }),
];

const unlisted = { name: "unlisted-place", severity: "error" } as const;
// 外部の相手の規則は、受け入れテストと dev/ のテストには当てない。
const tests = "^(?:acceptance/|test-support/|dev/.*" + testFile + ")";
const external = "^(?:src|dev/modules)/external/";
const packages = "(?:^|/)node_modules/";
const reexport = { name: "no-external-reexport", severity: "error" } as const;
const nodeModule = (names: string[]) => "^(?:node:)?(?:" + names.join("|") + ")(?:/|$)";
const nodeNames = [...Object.keys(exceptions).filter(name => name.startsWith("node:")).map(name => name.slice(5)), ...Object.keys(nodeExceptions)];
const reexportTarget = new RegExp(packages + "|" + nodeModule(nodeNames));
const network = "^(?:node:)?(?:http2?|https|tls|net|dgram|dns|quic)(?:/|$)";
const undeclared: DependencyType[] = ["npm-no-pkg", "npm-unknown"];
const notImport: DependencyType[] = [...undeclared, "unknown", "export"];
const declare = "この読み込みを外し、新しいライブラリが必要なら先に package.json に加える PR を出す。";
const fix = useExternal(eitherExternal);
const nodeRule = (name: string, places: string[], to: IRegularForbiddenRuleType["to"]): IRegularForbiddenRuleType => ({
  name: "node-" + name,
  severity: "error",
  comment: "この import を外し、src/external/ に用途に合った関数を作って使う（例：ファイルを読む、一覧を作る）。",
  from: { path: "^src/", pathNot: [external, ...at(places)] },
  to: { dependencyTypes: ["core"], ...to },
});
const nodeImports = [
  ...Object.entries(nodeExceptions).map(([name, places]) => nodeRule(name, places, { path: nodeModule([name]), dependencyTypesNot: ["export"] })),
  // 文字列を計算するだけの path と url は限らない。child_process、module、通信は別の規則が調べる。
  nodeRule("others", [], {
    pathNot: [nodeModule([...nodeNames, "path", "url"]), network],
  }),
];
// 未宣言の依存と再公開は、場所によらず専用の規則だけで報告する。
const imports = Object.entries(exceptions).map(([name, places]) => ({
  name: "external-" + name.replace("node:", ""),
  severity: "error" as const,
  comment: fix,
  from: { pathNot: [external, tests, ...at(places)] },
  to: {
    path: name.startsWith("node:") ? "^(?:node:)?" + name.slice(5) + "$" : packages + RegExp.escape(name) + "/",
    dependencyTypesNot: notImport,
  },
}));
const ruleSet: IFlattenedRuleSet & Pick<IConfiguration, "options"> = {
  options,
  forbidden: [
    ...directionRules,
    ...devRules,
    {
      name: "from-dev-to-test-support/",
      severity: "error",
      comment: `test-support/ は、dev/ のテストではないファイルから使わない。${move}`,
      from: { path: "^dev/", pathNot: testFile },
      to: { path: "^test-support/", pathNot: testFile },
    },
    {
      name: "no-test-import",
      severity: "error",
      comment: "*.test.ts を import すると、そのテストまで一緒に動く。使う処理を、テストではないファイルに移す。",
      from: {},
      to: { path: testFile, dependencyTypes: ["local"] },
    },
    // ファイルが何も import していなくても落とすため、場所は check() で調べる。ここには説明の文だけを置く。
    {
      ...unlisted,
      comment: "この場所は、使ってよい相手の一覧にない。dev/ なら dev/modules/ か dev/tasks/ のフォルダーに置く。ほかは .dependency-cruiser.ts の directions に場所と相手を足す。",
      from: { path: "^$" },
      to: {},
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
    ...nodeImports,
    {
      name: "other-packages",
      severity: "error",
      comment: fix,
      from: { pathNot: [external, tests] },
      to: { path: packages, pathNot: imports.map(rule => rule.to.path), dependencyTypesNot: notImport },
    },
    {
      ...reexport,
      comment: `そのまま再公開するのをやめ、${eitherExternal} に用途に合った関数を作って公開する。`,
      from: { pathNot: tests },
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
      comment: noNetwork,
      from: { pathNot: tests },
      to: { path: network },
    },
  ],
};

export default ruleSet;

// 同じ相手の import と export … from があると、dependency-cruiser は import だけを残す。
// 許可された import に限って再公開の有無を補う。export { name } は Oxlint が調べる。
function checkCombinedExports({ modules, summary }: ICruiseResult) {
  for (const { source, dependencies } of modules) {
    if (new RegExp(tests).test(source)) continue;
    const allowed = dependencies.filter(d => d.valid && d.dependencyTypes.includes("import") && reexportTarget.test(d.resolved));
    if (!allowed.length) continue;
    const { program } = parseSync(source, readFileSync(source, "utf8"));
    for (const node of program.body) {
      if (node.type !== "ExportAllDeclaration" && node.type !== "ExportNamedDeclaration") continue;
      // module は node: が付かないことがある（protocol に分かれる）。
      const match = allowed.find(d => d.module.replace(/^node:/, "") === node.source?.value.replace(/^node:/, ""));
      if (!match || summary.violations.some(v => v.from === source && v.to === match.resolved)) continue;
      match.valid = false;
      match.rules = [reexport];
    }
  }
}

// フォルダーどうしが一周して使い合うと、片方を直すたびに残りも確かめることになる。保守性（CHAR-2dda）を守るため、テストも含めて止める（#511）。
// 落ちたら、共通の部分を別のフォルダーに移す。例外の一覧は作らない。フォルダーを別々のパッケージに分け、循環を作れなくなったら外す。
function folderCycles(modules: ICruiseResult["modules"]) {
  const uses = new Map<string, Map<string, string[]>>();
  for (const { source, dependencies } of modules) {
    for (const { resolved } of dependencies) {
      const [from, to] = [dirname(source), dirname(resolved)];
      // ルート直下の設定ファイルは、1 つのまとまりではないので数えない。
      if (from === to || from === "." || to === ".") continue;
      const targets = uses.get(from) ?? new Map<string, string[]>();
      uses.set(from, targets);
      targets.set(to, [...targets.get(to) ?? [], `    ${source} → ${resolved}`]);
    }
  }
  const reach = (folder: string, seen = new Set<string>()): Set<string> => {
    for (const next of uses.get(folder)?.keys() ?? []) if (!seen.has(next)) reach(next, seen.add(next));
    return seen;
  };
  const byName = ([a]: [string, unknown], [b]: [string, unknown]) => a < b ? -1 : 1;
  const cycles = new Map<string, string[]>();
  for (const [from, targets] of [...uses].sort(byName)) {
    const loop = [...reach(from)].filter(folder => reach(folder).has(from)).sort().join("、");
    for (const [to, imports] of [...targets].sort(byName)) {
      if (reach(to).has(from)) cycles.set(loop, [...cycles.get(loop) ?? [], `  ${from} → ${to}`, ...imports.sort()]);
    }
  }
  return [...cycles].map(([loop, lines]) => `error folder-cycle: 次のフォルダーが、一周して使い合っている：${loop}\n${lines.join("\n")}\n` +
    "  共通の部分を、どれからも使える別のフォルダーに移す。例外は足さない。\n").join("\n");
}

export async function check() {
  // ファイルを直接渡すと、解析の起点には exclude と doNotFollow が適用されない。
  const skip = new RegExp(options.doNotFollow.path);
  const files = gitOutput(["ls-files", "-z"], { timeout: 15_000 }).split("\0")
    .filter(file => /\.[cm]?[jt]sx?$/.test(file) && !excluded.test(file) && !skip.test(file));
  if (!files.length) throw new Error("解析したモジュールが 0 件です。git ls-files と除外条件を確認してください。");
  const tsConfig = extractTSConfig(options.tsConfig.fileName);
  const { output } = await cruise(files, { ruleSet, validate: true }, {}, { tsConfig });
  if (typeof output === "string") throw new Error("解析の結果が文字列です。cruise() に outputType を渡さないでください。");
  // import 先として名前だけ載ったファイルは解析件数に含めない。
  const empty = ["src/", "dev/", "acceptance/", workflows].filter(root =>
    !output.modules.some(({ source, followable }) => followable !== false && source.startsWith(root)));
  if (empty.length) throw new Error(`解析したモジュールが 0 件です。${empty.join("、")} と解析の設定を確認してください。`);
  checkCombinedExports(output);
  for (const module of output.modules) {
    if (!files.includes(module.source) || !module.source.includes("/") || Object.keys(directions).some(place => module.source.startsWith(place))) continue;
    module.valid = false;
    module.rules = [unlisted];
  }
  const { output: report, exitCode } = await format(output, { outputType: "err-long" });
  if (typeof report !== "string") throw new Error("違反の一覧が文字列ではありません。outputType を確認してください。");
  const cycles = folderCycles(output.modules);
  // 違反がないときの「no dependency violations found」を、循環の上に出さない。
  return cycles ? { output: (exitCode ? report : "") + cycles, exitCode: 1 } : { output: report, exitCode };
}

if (import.meta.main) {
  const { output, exitCode } = await check();
  process.stdout.write(output);
  // CLI の終了コードは違反数なので、256 件で 0 に戻る。
  process.exitCode = exitCode === 0 ? 0 : 1;
}
