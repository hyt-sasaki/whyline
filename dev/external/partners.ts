// コマンド名と import 先は一覧にない名前も拾う。それ以外の手がかりも、
// 許可の行を消しても検出が残るように、ここで相手の名前に対応付ける。
export const names: Record<string, RegExp> = {
  GitHub: /\b(?:GITHUB|GH)_\w+|\bapi\.github\.com\b|(["'`])gh\1|\bgh[ \t]+[a-z-][\w-]*|@(?:octokit|actions)\/[\w.-]+/g,
  CUE: /\b(?:CUE_\w+|GOMAXPROCS|GOGC)\b/g,
  git: /\bGIT_\w+/g,
  フック: /\b(?:hookSpecificOutput|hookEventName|hook_event_name|tool_name|tool_input|tool_use_id|permissionDecision(?:Reason)?)\b|\badditionalContext\b(?=["']?\s*:)/g,
  OPA: /\bOPA_\w+|\bcommand -v opa\b/g,
  mise: /\bMISE_\w+/g,
  Oxlint: /\bnode_modules\/oxlint\/bin\/oxlint\b/g,
  "dependency-cruiser": /\bnode_modules\/dependency-cruiser\/bin\/dependency-cruiser\.mjs\b/g,
  "GitHub Pages": /\brequest\s*=\s*fetch\b/g,
};

export type Partner = {
  name: string;
  commands?: string[];
  imports?: string[];
  places: string[];
};

const workflows = ".github/workflows/";
const policy = "fixtures/policy.test.ts";
const layers = "scenarios/UC-16.keep-a-chosen-structure-rule/01-choose-rule.patch";

// 末尾の / はその配下を許す。
export const partners: Partner[] = [
  { name: "GitHub", places: [
    "dev/github/", ".github/", "src/template/ci/github.yml", "acceptance/SPEC-80xn.github-workflow.test.ts",
  ] },
  { name: "GitHub Pages", places: ["dev/dashboard/state.ts"] },
  { name: "CUE", commands: ["cue"], places: [
    "src/external/cue.ts", "dev/external/cue.ts", workflows + "required-checks.ts", workflows + "review-route.yml",
  ] },
  { name: "git", commands: ["git"], places: [
    "src/external/git.ts", "dev/external/git.ts", workflows + "ruleset-apply.ts", workflows + "review-route.yml", policy,
  ] },
  { name: "フック", places: ["src/external/agent-hook.ts", "dev/session-start.ts", "apm/.apm/hooks/"] },
  { name: "OPA", commands: ["opa"], places: ["src/external/opa.ts", policy] },
  { name: "unbash", imports: ["unbash"], places: ["src/external/shell.ts", "src/kernel/changes.ts"] },
  { name: "mise", commands: ["mise"], places: [
    "dev/skill-commands.ts", "dev/artifacts-put.ts", "dev/audit-weekly.ts", "src/kernel/guard-env.sh", "src/external/opa.ts",
    "apm/.apm/hooks/", ".codex/", ".github/",
  ] },
  { name: "npm", commands: ["npm", "npx"], places: ["dev/sandbox.ts"] },
  { name: "tar", commands: ["tar"], places: ["dev/external/git.ts"] },
  { name: "readlink", commands: ["readlink"], places: ["src/external/symlinks.ts"] },
  { name: "シェル", commands: ["/bin/sh"], places: ["src/external/git.ts", "src/external/opa.ts"] },
  { name: "whyline", commands: ["./node_modules/.bin/whyline"], imports: ["@whyline/kit"], places: ["apm/.apm/hooks/session-start.cjs", layers] },
  { name: "Oxigraph", imports: ["oxigraph"], places: ["src/kernel/graph.ts", "src/tools/query.ts"] },
  { name: "Oxc", imports: ["oxc-parser", "oxc-resolver"], places: ["src/kernel/source-paths.ts", "dev/check-lint-comments.ts"] },
  { name: "Chromium", imports: ["playwright-core"], places: ["dev/check-browser.ts", "dev/dashboard/"] },
  { name: "marked", imports: ["marked"], places: ["dev/"] },
  { name: "Oxlint", imports: ["oxlint"], places: ["oxlint.config.ts", "config/layers/oxlint.mjs", "dev/check-lint-comments.ts", "mise.toml"] },
  { name: "dependency-cruiser", imports: ["dependency-cruiser"], places: [".dependency-cruiser.mjs", "config/dependency-cruiser.cjs", "dev/deps-diff.ts", layers] },
  { name: "Node.js", imports: ["child_process"], places: [
    "src/main.ts", "src/kernel/changes.ts", "src/tools/test.ts", "dev/", "apm/.apm/hooks/", "config/layers/",
    "src/external/cue.ts", "src/external/git.ts", "src/external/opa.ts", "src/external/symlinks.ts", policy,
    workflows + "required-checks.ts", workflows + "ruleset-apply.ts", workflows + "check-workflows.test.ts", workflows + "ruleset-apply.test.ts",
    workflows + "merge-route.ts",
    "scenarios/UC-08.implement-a-req/01-add-acceptance.patch", layers,
  ] },
];
