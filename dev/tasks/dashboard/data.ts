import { requiredSources } from "../../../.github/workflows/required-checks.ts";
import { list, repo, repositoryUrl, type Api } from "../../modules/github/api.ts";
import { sha, validId, type GitHubPull } from "../../modules/github/responses.ts";
import { readDecision, references } from "../../modules/issue-pr/public.ts";
import { turn } from "../../modules/merge/public.ts";
import { development, localIssues, pinnedIssue, readIssues, roadmap, type Pull } from "../../modules/roadmap/public.ts";
import { dependencyTree, mergeOrder } from "./graph.ts";
import { urgent } from "./urgent.ts";
import { place, withDraft, type Place } from "./place.ts";
import { day } from "../../modules/github/dates.ts";
import { isDeferred, labeled, needsDecision, weeks } from "./weeks.ts";
import { count, mainCheck, project, type Project } from "./progress.ts";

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
  const { head, commands, assignments, requirements, history, limits } = source ?? project();
  const check = mainCheck(api, head);
  const stages = roadmapData.stages.map(stage => {
    const assigned = issues.filter(i => i.milestone?.number === stage.number);
    const { after = [], budget = "" } = stage.goal as { after?: string[]; budget?: string };
    const goal = { ...stage.goal, status: source?.goalStatus?.[stage.id] ?? stage.goal.status };
    return { ...stage, goal, after, budget, assigned, ...count(requirements, stage.id) };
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
    const next = turn(api, pr, required);
    return { ...pr, targets, closes, turn: { ...next, label: withDraft(pr, next.label) } };
  });
  if (new Set(pulls.map(p => p.number)).size !== pulls.length) throw new Error("PR の番号が重複しています。再取得してください。");
  const current = pulls.filter(p => p.turn.active);
  const openPulls = pulls.filter(p => p.state === "open").map(p => {
    const { merge, before } = readDecision(p.body);
    return { ...p, merge, before: before.filter(n => n !== p.number) };
  });
  const placed = place(openPulls, new Map(pulls.map(p => [p.number, p])));
  const isOpen = new Set(openPulls.map(p => p.number));
  const ordered = mergeOrder(openPulls.map(p => ({ ...p, before: p.before.filter(n => isOpen.has(n)) })))
    .map(p => ({ ...p, ...placed.get(p.number)! }));
  const inPlace = (name: Place) => ordered.filter(p => p.place === name);
  const linked = (id: number) => pulls.filter(p => p.targets.includes(id));
  const active = new Set(current.flatMap(p => p.targets));
  const decisions = open.filter(needsDecision).sort((a, b) => a.number - b.number);
  const deferred = open.filter(isDeferred);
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
    // 閉じた相手も読み、24 時間の変化に使う。相手が 1 件もないときだけ取得を省く。
    const deps = issue.issue_dependencies_summary?.total_blocked_by === 0 ? [] :
      localIssues(api, `issues/${issue.number}/dependencies/blocked_by`);
    blockers.set(issue.number, [...deps.filter(i => i.repository_url === repositoryUrl).map(i => i.number),
      ...references(issue.body, "blocked")]);
  }
  // 開いている PR のマージを待つ Issue は、まだ始められない。
  const pullsAhead = (i: (typeof open)[number]) => blockers.get(i.number)!.filter(n => isOpen.has(n));
  for (const i of open) if (pullsAhead(i).length) occupied.add(i.number);
  const tree = dependencyTree(open, blockers, occupied);
  const underway = new Set<number | undefined>(stages.filter(s => s.goal.status === "active").map(s => s.number));
  const goal = new Set<number | undefined>(stages.map(s => s.number));
  // 進行中の目的、ほかの目的（M1〜M6）、それ以外の順。同じ段では優先の印を先にする。「次」と「管理者の対応待ち」の両方が使う。
  const rank = (i: (typeof open)[number]) => (underway.has(i.milestone?.number) ? 4 : goal.has(i.milestone?.number) ? 2 : 0) +
    Number(labeled(i, "priority:high"));
  const queue = urgent(inPlace("管理者の対応待ち"), { open, blockers, pulls: openPulls },
    targets => Math.max(0, ...targets.flatMap(n => byId.get(n) ?? []).map(rank)));
  const ready = open.filter(i => tree.nodes.get(i.number)!.ready)
    .sort((a, b) => rank(b) - rank(a) || a.number - b.number);
  // 前の状態は保存せず、GitHub の時刻だけで 24 時間の変化を決める。
  const recent = (time: string | null | undefined) => {
    const at = Date.parse(time ?? "");
    return at >= now - day && at <= now;
  };
  const closed = issues.filter(i => recent(i.closed_at));
  const merged = pulls.filter(p => recent(p.merged_at));
  const finished = new Set([...closed, ...merged].map(({ number }) => number));
  const changes = {
    closed, merged,
    ready: ready.filter(i => recent(i.created_at) || blockers.get(i.number)!.some(n => finished.has(n))),
  };
  const waiting = open.filter(i => (tree.nodes.get(i.number)!.blockedBy.length || pullsAhead(i).length) && !active.has(i.number));

  function stream(m?: number) {
    if (m === development) return "開発者体験";
    if (m && board.stages.some(s => s.number === m)) return "本機能";
    return "未設定";
  }
  // 対象の Issue の分類を優先し、なければ PR のマイルストーンを使う。
  function category(pr: Pull) {
    const name = (m?: number) => m === development ? "開発者体験" : board.stages.find(s => s.number === m)?.code ?? "";
    const targets = new Set(pr.targets.map(n => name(byId.get(n)?.milestone?.number)).filter(Boolean));
    return [...targets].join("・") || name(pr.milestone?.number);
  }
  const lanes = (["本機能", "開発者体験", "未設定"] as const).map(name => ({
    name, next: ready.filter(i => stream(i.milestone?.number) === name),
    waiting: waiting.filter(i => stream(i.milestone?.number) === name),
  }));
  // 同じ GraphQL が読めなくても、PR ごとの理由は載せ、往復の平均だけを欠測にする。
  const weekly = weeks(now, issues, pulls, merged => {
    try { return reviewAverage(api, merged); } catch { return null; }
  });
  return { now, head, commands, check, assignments, requirements, history, limits, issues, byId, pulls, board, slices, tree, pullsAhead, ready, changes, lanes,
    decisions, queue, inPlace, category, linked, active, weekly };
}
export type Dashboard = ReturnType<typeof dashboard>;
