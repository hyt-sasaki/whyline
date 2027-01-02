import type { Api } from "./api.ts";

// GitHub の応答の形は、使う側で書かずにここから import する。
export type Milestone = { number: number; title: string; due_on: string | null };
export type Issue = {
  number: number; state: "open" | "closed"; milestone: Milestone | null; pull_request?: { merged_at: string | null };
  node_id: string; title: string; body: string | null; user: { login: string } | null;
  created_at: string; closed_at: string | null; labels: { name: string }[];
  repository_url: string; sub_issues_summary?: { total: number; completed: number };
  // blocked_by は開いている相手だけ、total_blocked_by は閉じた相手も数える。
  issue_dependencies_summary?: { blocked_by: number; total_blocked_by: number };
};

export type Comment = { user: { login: string } | null; body: string | null; created_at: string };

export type GitHubPull = Pick<Issue, "number" | "node_id" | "title" | "state" | "milestone" | "body" | "labels"> & {
  draft: boolean; updated_at: string; merged_at: string | null; head: { sha: string }; base: { ref: string; sha: string };
  stack?: { id: number; base: { ref: string }; position: number; size: number } | null;
};
export type Repository = { id: number; full_name: string };
// changed_files と mergeable は、一覧の応答にはなく、1 件ずつ読んだときだけ付く。
export type PullDetail = GitHubPull & {
  head: { repo: Repository | null }; base: { repo: Repository };
  commits: number; changed_files: number; mergeable: boolean | null; mergeable_state: string;
};

// patch は、バイナリのファイルと大きいファイルには付かない。
export type ChangedFile = {
  filename: string; previous_filename?: string; status: string; sha: string; additions: number; deletions: number; patch?: string;
};

// 短い番号は、別のコミットと重なりうるので認めない。
export const sha = /^[0-9a-f]{40}$/;

export function validId(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

export function readPull(api: Api, number: number | string) {
  return api("GET", `pulls/${number}`) as PullDetail;
}

// base から分かれたあとの変更だけを返す。ファイルは 300 件までしか返らない。
export function readDiff(api: Api, base: string, commit: string) {
  return (api("GET", `compare/${encodeURIComponent(base)}...${commit}`) as { files: ChangedFile[] }).files;
}
