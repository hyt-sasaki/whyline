// import は check:deps で調べる。環境変数などは許可の行を消しても検出できるようにする。
export const names: Record<string, RegExp> = {
  GitHub: /\b(?:GITHUB|GH)_\w+|\bapi\.github\.com\b|(["'`])gh\1|\bgh[ \t]+[a-z-][\w-]*|@(?:octokit|actions)\/[\w.-]+/g,
  CUE: /\b(?:CUE_\w+|GOMAXPROCS|GOGC)\b/g,
  git: /\bGIT_\w+/g,
  フック: /\b(?:hookSpecificOutput|hookEventName|hook_event_name|tool_name|tool_input|tool_use_id|permissionDecision(?:Reason)?)\b|\badditionalContext\b(?=["']?\s*:)/g,
  OPA: /\bOPA_\w+|\bcommand -v opa\b/g,
  mise: /\bMISE_\w+/g,
  Oxlint: /\bnode_modules\/oxlint\/bin\/oxlint\b/g,
  "dependency-cruiser": /\bnode_modules\/dependency-cruiser\/bin\/dependency-cruiser\.mjs\b/g,
  "GitHub Pages": /\brequest\s*=\s*fetch\b(?!\s*\()/g,
};

export type Partner = {
  name: string;
  commands?: string[];
  places: string[];
};

const workflows = ".github/workflows/";
// 配る解説スキルのコマンド。1 つだけで入るので、src/ も dev/ も使わない（DEC-8zps）。
export const explainer = "apm/.apm/skills/whyline-explainer/scripts/";
const policy = "fixtures/policy.test.ts";
const layers = "scenarios/UC-16.keep-a-chosen-structure-rule/01-choose-rule.patch";

// src/external/ と dev/modules/external/ の外で使う場所。末尾の / はその配下を許す。
// GitHub と通信は external/ の中でもここにある場所に限る。
export const partners: Partner[] = [
  { name: "GitHub", places: [
    "dev/modules/github/", ".github/", "src/template/ci/github.yml",
    "acceptance/SPEC-80xn.github-workflow.test.ts", "acceptance/SPEC-ppab.stacked-pr.test.ts",
  ] },
  { name: "CUE", commands: ["cue"], places: [
    workflows + "required-checks.ts", workflows + "review-route.yml", "fixtures/id-body.test.ts", explainer,
  ] },
  { name: "git", commands: ["git"], places: [
    workflows + "ruleset-apply.ts", workflows + "review-route.yml", policy, explainer,
  ] },
  { name: "フック", places: ["apm/.apm/hooks/", "dev/tasks/kit/bundle-smoke.ts"] },
  { name: "エージェント", commands: ["claude", "codex"], places: [] },
  { name: "OPA", commands: ["opa"], places: [policy] },
  { name: "mise", commands: ["mise"], places: [
    "dev/tasks/agents/hooks.cue", "dev/tasks/agents/skill-commands.ts", "dev/tasks/pr-check/artifacts-put.ts", "dev/tasks/weekly/audit-weekly.ts", "dev/tasks/check/check-once.ts", "src/kernel/guard-env.sh",
    "apm/.apm/hooks/", ".codex/", ".github/", "mise.toml",
  ] },
  { name: "npm", commands: ["npm", "npx"], places: ["dev/tasks/kit/sandbox.ts", "dev/tasks/kit/bundle.ts", "dev/tasks/kit/bundle-smoke.ts", explainer] },
  { name: "tar", commands: ["tar"], places: [] },
  { name: "readlink", commands: ["readlink"], places: [] },
  { name: "シェル", commands: ["/bin/sh"], places: [] },
  { name: "whyline", commands: ["whyline"], places: ["apm/.apm/hooks/"] },
  { name: "Oxlint", places: ["dev/tasks/lint/check-lint-comments.ts", "mise.toml"] },
  { name: "dependency-cruiser", places: ["dev/tasks/pr-check/deps-diff.ts", layers] },
];

export const useExternal = (gateway: string) => `このファイルで直接使うのをやめ、${gateway} の関数を使う。なければ足す。`;
export const eitherExternal = "src/ なら src/external/、dev/ なら dev/modules/external/";
export const noNetwork = "ここでの通信をやめ、先に通信する場所を決める PR を出す。";
