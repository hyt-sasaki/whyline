import { requiredSources } from "../../.github/workflows/required-checks.ts";
import { list, repo, repositoryUrl, type Api } from "../github/api.ts";
import { validId, type GitHubPull } from "../github/responses.ts";
import { development, localIssues, pinnedIssue, readIssues, roadmap, type Pull } from "../roadmap/roadmap.ts";
import { dependencyTree, mergeOrder } from "./graph.ts";
import { isDeferred, labeled, needsDecision, weeks } from "./weeks.ts";
import { sha, turn } from "./turn.ts";
import { count, mainCheck, project, type Project } from "./progress.ts";

// 本文をコマンドや URL として使わない。自リポジトリの番号だけを、該当する行の先頭から読む。
export function references(body: string | null, kind: "targets" | "closes" | "blocked" | "before") {
  const prefix = kind === "blocked" ? /^blocked\s+by\b:?\s*/i : /^(?:refs|close[sd]?|fix(?:es|ed)?|resolve[sd]?)\b:?\s*/i;
  let level = 0;
  const numbers = new Set<number>();
  let fence = "";
  for (const line of (body ?? "").replace(/<!--[^]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) fence = "";
      continue;
    }
    if (marker) { fence = marker; continue; }
    if (kind === "targets") {
      const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
      if (heading) {
        if (heading[1].length <= level) level = 0;
        if (/^対象の[ \t]*Issue$/i.test(heading[2])) level = heading[1].length;
        continue;
      }
      if (!level) continue;
    }
    let rest = line.replace(/^ {0,3}(?:[-*+] )?/, "");
    if (kind === "before") {
      if (!/^先に入れる[ \t]+PR[ \t]*[：:]/.test(rest)) continue;
      // 理由を挟んで複数の番号が並ぶ。別のリポジトリの owner/repo#番号 は拾わない。
      for (const [, digits] of rest.matchAll(/(?<![\w./#-])#([1-9]\d*)(?!\w)/g)) {
        const id = Number(digits);
        if (validId(id)) numbers.add(id);
      }
      continue;
    }
    if (!prefix.test(rest)) continue;
    let closes = false;
    while (rest) {
      const word = prefix.exec(rest)?.[0];
      if (word) {
        closes = !/^refs/i.test(word);
        rest = rest.slice(word.length);
      }
      const match = /^(?:(?:([\w.-]+\/[\w.-]+)?#)|https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/)([1-9]\d*)(?=$|[\s,、。;()（）]|\.$)/i.exec(rest);
      if (!match) break;
      const owner = match[1] ?? match[2] ?? repo;
      const id = Number(match[3]);
      if (owner.toLowerCase() === repo && validId(id) && (kind !== "closes" || closes)) numbers.add(id);
      rest = rest.slice(match[0].length).replace(/^[\s,、;]+/, "");
    }
  }
  return [...numbers];
}

type Review = { state: string; commit_id: string | null; submitted_at: string | null };
type ReviewNode = {
  number: number; repository: { nameWithOwner: string };
  reviews: { pageInfo: { hasNextPage: boolean }; nodes: { state: string; submittedAt: string | null; commit: { oid: string } | null }[] };
};

// 直近 4 週の PR を 1 本ずつ取り直すと、短時間に複数回の更新が重なったときに API の上限に達する。
// 週ごとにまとめ、レビューが 100 件を超える PR だけ REST の全ページをたどる。
function reviewAverage(api: Api, merged: Pull[]): number | null {
  const query = `query($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on PullRequest {
        number repository { nameWithOwner }
        reviews(first: 100) { pageInfo { hasNextPage } nodes { state submittedAt commit { oid } } }
      }
    }
  }`;
  let total = 0;
  for (let i = 0; i < merged.length; i += 50) {
    const batch = merged.slice(i, i + 50);
    const ids = batch.map(p => p.node_id);
    const result = api("POST", "graphql", { query, variables: { ids } }) as {
      data?: { nodes: (ReviewNode | null)[] }; errors?: unknown[];
    };
    if (result.errors?.length) return null;
    for (const pr of batch) {
      const node = result.data?.nodes.find(n => n?.number === pr.number && n.repository.nameWithOwner === repo);
      if (!node?.reviews) return null;
      const reviews = node.reviews.pageInfo.hasNextPage
        ? list<Review>(api, `pulls/${pr.number}/reviews`)
        : node.reviews.nodes.map(r => ({ state: r.state, commit_id: r.commit?.oid, submitted_at: r.submittedAt }));
      const versions = new Set<string>();
      for (const { state, commit_id, submitted_at } of reviews) {
        if (!["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(state)) continue;
        if (!submitted_at || !Number.isFinite(Date.parse(submitted_at)) || !commit_id || !sha.test(commit_id)) return null;
        if (Date.parse(submitted_at) <= Date.parse(pr.merged_at!)) versions.add(commit_id);
      }
      total += versions.size;
    }
  }
  return merged.length ? total / merged.length : null;
}

export function dashboard(api: Api, now: number, source?: Project) {
  const repository = api("GET", "") as { full_name: string; visibility: string; private: boolean };
  if (repository.full_name !== repo || repository.visibility !== "public" || repository.private !== false) {
    throw new Error("公開リポジトリを確認できないため、ページを生成しません。");
  }
  const issues = readIssues(api);
  if (issues.some(i => i.repository_url !== repositoryUrl)) throw new Error("Issue の公開元を確認できません。");
  const byId = new Map(issues.map(i => [i.number, i]));
  const roadmapData = roadmap(api, issues, true);
  const { head, commands, assignments, requirements, history } = source ?? project();
  const check = mainCheck(api, head);
  const stages = roadmapData.stages.map(stage => {
    const assigned = issues.filter(i => i.milestone?.number === stage.number);
    const { after = [], budget = "" } = stage.goal as { after?: string[]; budget?: string };
    return { ...stage, after, budget, assigned, ...count(requirements, stage.id) };
  });
  const board = { ...roadmapData, stages, reqTotal: stages.reduce((sum, s) => sum + s.reqTotal, 0) };
  const open = issues.filter(i => i.state === "open" && i.number !== pinnedIssue);
  const required = requiredSources();
  const pulls = [...list<GitHubPull>(api, "pulls?state=all&sort=created&direction=asc")].map(pr => {
    if (!validId(pr.number) || typeof pr.node_id !== "string" || !/^[a-zA-Z0-9_+/=-]+$/.test(pr.node_id)) {
      throw new Error("PR の番号を確認できません。");
    }
    const body = typeof pr.body === "string" ? pr.body : null;
    const targets = references(body, "targets").filter(n => byId.has(n));
    const closes = references(body, "closes").filter(n => byId.has(n));
    return { ...pr, targets, closes, turn: turn(api, pr, required) };
  });
  if (new Set(pulls.map(p => p.number)).size !== pulls.length) throw new Error("PR の番号が重複しています。再取得してください。");
  const current = pulls.filter(p => p.turn.active);
  const drafts = pulls.filter(p => p.turn.kind === "draft");
  const linked = (id: number) => pulls.filter(p => p.targets.includes(id));
  const active = new Set(current.flatMap(p => p.targets));
  const decisions = open.filter(needsDecision).sort((a, b) => a.number - b.number);
  const deferred = open.filter(isDeferred);
  const openPulls = new Set(pulls.filter(p => p.state === "open" && !p.merged_at).map(p => p.number));
  const mergeable = mergeOrder(current.filter(p => p.turn.kind === "manager").map(p => ({
    ...p, before: references(p.body, "before").filter(n => n !== p.number && openPulls.has(n)).sort((a, b) => a - b),
  })));
  const otherOpen = pulls.filter(p => p.state === "open" && p.turn.kind !== "manager").length;
  const occupied = new Set([...active, ...decisions.map(i => i.number), ...deferred.map(i => i.number)]);
  const slices = board.progress.map(slice => {
    const children = slice.children.map(i => {
      const item = byId.get(i.number);
      if (!item || i.repository_url !== repositoryUrl || i.state !== item.state) {
        throw new Error("子 Issue と一覧が一致しません。再取得してください。");
      }
      return item;
    });
    if (children.length) occupied.add(slice.parent.number);
    const working = children.filter(i => i.state === "open" && active.has(i.number)).length;
    return { ...slice, children, working, todo: children.length - slice.completed - working };
  });

  const blockers = new Map<number, number[]>();
  for (const issue of open) {
    const deps = issue.issue_dependencies_summary?.blocked_by === 0 ? [] :
      localIssues(api, `issues/${issue.number}/dependencies/blocked_by`);
    blockers.set(issue.number, [...deps.filter(i => i.repository_url === repositoryUrl).map(i => i.number),
      ...references(issue.body, "blocked")]);
  }
  const tree = dependencyTree(open, blockers, occupied);
  const underway = new Set<number | undefined>(stages.filter(s => s.goal.status === "active").map(s => s.number));
  const rank = (i: (typeof open)[number]) => Number(underway.has(i.milestone?.number)) * 2 + Number(labeled(i, "priority:high"));
  const ready = open.filter(i => tree.nodes.get(i.number)!.ready)
    .sort((a, b) => rank(b) - rank(a) || a.number - b.number);
  const waiting = open.filter(i => tree.nodes.get(i.number)!.blockedBy.length && !active.has(i.number));

  function stream(m?: number) {
    if (m === development) return "開発者体験";
    if (m && board.stages.some(s => s.number === m)) return "本機能";
    return "未設定";
  }
  function pullStream(pr: Pull) {
    const inferred = new Set(pr.targets.map(n => stream(byId.get(n)?.milestone?.number)));
    return inferred.size === 1 && !inferred.has("未設定") ? [...inferred][0] : stream(pr.milestone?.number);
  }
  const lanes = (["本機能", "開発者体験", "未設定"] as const).map(name => ({
    name, now: current.filter(p => pullStream(p) === name),
    next: ready.filter(i => stream(i.milestone?.number) === name),
    waiting: waiting.filter(i => stream(i.milestone?.number) === name),
  }));
  // 同じ GraphQL が読めなくても、PR ごとの理由は載せ、往復の平均だけを欠測にする。
  const weekly = weeks(now, issues, pulls, merged => {
    try { return reviewAverage(api, merged); } catch { return null; }
  });
  return { now, head, commands, check, assignments, requirements, history, issues, byId, pulls, board, slices, tree, ready, lanes,
    decisions, mergeable, otherOpen, drafts, linked, active, weekly };
}
export type Dashboard = ReturnType<typeof dashboard>;
