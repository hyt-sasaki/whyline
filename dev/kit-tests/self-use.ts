type Reference = { file: string; name: string };
type Reason = { reason: string; use?: never };
export type Row = { prefix: string; files?: string } & (Reason | { use: [Reference, ...Reference[]]; reason?: never });

function skill(name: string): Row {
  return {
    prefix: `apm/.apm/skills/${name}/`,
    use: [
      { file: `.agents/skills/${name}/SKILL.md`, name: `name: ${name}` },
      { file: `.claude/skills/${name}/SKILL.md`, name: `name: ${name}` },
    ],
  };
}

// 上から最初に当たる行を使う。個別のファイルはフォルダーより先に書く。
// 末尾が / なら配下をまとめる。ルールは CLI が読む直下の .rq だけを対象にする。
export const shipped: Row[] = [
  { prefix: "LICENSE", use: [{ file: "README.md", name: "(LICENSE)" }] },
  { prefix: "README.md", reason: "導入する人向けの案内。開発の手順は AGENTS.md に書いている。" },
  { prefix: "package.json", use: [{ file: "src/kernel/changes.ts", name: 'read("package.json")' }] },
  { prefix: "apm/config/dependency-cruiser.mts", use: [{ file: "dev/tasks/pr-check/deps-diff.ts", name: "apm/config/dependency-cruiser.mts" }] },
  { prefix: "dist/", use: [{ file: "mise.toml", name: "node src/main.ts check" }] },
  { prefix: "ledger/schema.cue", use: [{ file: "src/tools/test.ts", name: "ledger/schema.cue" }] },
  { prefix: "rules/", files: "*.rq", use: [
    { file: "src/tools/check.ts", name: 'join(kit, "rules")' },
    { file: "src/tools/check.ts", name: 'endsWith(".rq")' },
  ] },
  { prefix: "rules/policy/shell.rego", use: [{ file: "policy/shell.rego", name: "import data.whyline.shell" }] },
  { prefix: "apm/config/tsconfig.json", use: [{ file: "tsconfig.json", name: "./apm/config/tsconfig.json" }] },
  { prefix: "apm/config/layers/", reason: "3 層の構成を選ぶ製品向けのサンプル。whyline 自身はこの構成を取らない（DEC-w4rn）。" },
  { prefix: "src/template/", reason: "新しいプロジェクトの初期化時にコピーする雛形。配布後の動作はシナリオで検査する。" },
  skill("whyline-upstream"),
  skill("whyline-change"),
  skill("whyline-decide"),
  skill("whyline-inconsistency"),
  { prefix: "apm/.apm/skills/whyline-characteristics/", reason: "whyline 自身の特性は決めてあり、ledger/characteristics.cue に書いている（#112）。" },
  { prefix: "apm/.apm/skills/whyline-check/", reason: "開発時の検査手順は AGENTS.md 冒頭の数行で足りる（#312）。" },
  { prefix: "apm/.apm/skills/whyline-explainer/", reason: "dev/ と開発用のスキルにある同じ処理と文を消す PR で、リンクを置いて使い始める（#856）。" },
  { prefix: "apm/.apm/skills/whyline-start/", reason: "新しいプロジェクトにキットを導入するための手順（#312）。" },
  { prefix: "apm/.apm/hooks/", reason: "配るフックは mise で入れた CLI を呼ぶ。開発時は手元のソースを直接呼ぶ。" },
  { prefix: "apm/.apm/instructions/", reason: "導入先の AI エージェントに渡す約束。whyline 自身では AGENTS.md に書いている。" },
];

export const viewpoints = ".apm/skills/design-viewpoints/viewpoints/";
export const localOnly: (Reason & { prefix: string })[] = [
  { prefix: "src/kernel/guard-env.sh", reason: "このリポジトリの編集前後のフックで Node.js と CUE の実行環境を整える。" },
  { prefix: "src/tsconfig.build.json", reason: "npm パッケージを作るときだけコンパイラに渡す設定。" },
  { prefix: viewpoints, reason: "src/kernel/graph.ts が読む場所は SPEC-t6kc で定めている。設計の観点をまとめたスキルは開発用に別途用意する。" },
];
