import { isCheckProposal, reviewFields, viewId } from "./review-viewpoints.ts";
import { github, list, repo, type Api } from "../../modules/github/api.ts";
import type { GitHubPull } from "../../modules/github/responses.ts";

type Review = { id: number; state: string; user: { login: string } | null; body: string | null };
type Tree = { truncated: boolean; tree: { path: string; mode: string }[] };

// 対象にするマージの件数とは別に、書式のそろったレビューの件数で決める。
const minReviewsForRemoval = 20;

function prNumbers(numbers: number[]) {
  return [...new Set(numbers)].map(number => "#" + number).join("、");
}

function latestMerges(api: Api) {
  // GitHub はマージ順を指定できない。作成順で全ページを読み、マージ日時で並べ直す。
  const merged = new Map<number, number>();
  for (const pr of list<GitHubPull>(api, "pulls?state=closed&base=main&sort=created&direction=asc")) {
    if (pr.merged_at === null) continue;
    const at = Date.parse(pr.merged_at);
    if (!Number.isSafeInteger(pr.number) || pr.number < 1 || !Number.isFinite(at) ||
        (merged.has(pr.number) && merged.get(pr.number) !== at)) throw new Error();
    merged.set(pr.number, at);
  }
  return [...merged].sort(([a, x], [b, y]) => y - x || b - a).slice(0, 20).map(([number]) => number);
}

function candidates(commit: string, api: Api) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error();
  const snapshot = api("GET", `git/trees/${commit}?recursive=1`) as Tree;
  if (snapshot.truncated !== false || !Array.isArray(snapshot.tree)) throw new Error();
  const views = new Map<string, { total: number; checks: number }>();
  for (const entry of snapshot.tree) {
    const id = viewId(entry.path, entry.mode);
    if (id) views.set(id, { total: 0, checks: 0 });
  }

  const pulls = latestMerges(api);
  const kinds = new Map<string, number[]>();
  const seen = new Set<number>();
  const incomplete: number[] = [];
  const incompleteWithFindings: number[] = [];
  const [owner] = repo.split("/");
  let counted = 0, unclassified = 0;
  for (const number of pulls) {
    for (const review of list<Review>(api, `pulls/${number}/reviews`)) {
      if (review.user?.login !== owner || !["APPROVED", "COMMENTED", "CHANGES_REQUESTED"].includes(review.state) ||
          !review.body?.startsWith("検査の担当のレビュー")) continue;
      if (!Number.isSafeInteger(review.id) || review.id < 1) throw new Error();
      if (seen.has(review.id)) continue;
      seen.add(review.id);
      const { missing, items, hasFindings } = reviewFields(review.body);
      if (missing.size || items.some(({ view, prevention }) =>
        view === "なし" ? !prevention : !views.has(view ?? ""))) {
        incomplete.push(number);
        if (hasFindings) incompleteWithFindings.push(number);
        continue;
      }
      counted++;
      for (const { view, prevention, kind } of items) {
        if (view === "なし") {
          if (!kind) {
            unclassified++;
            continue;
          }
          const hits = kinds.get(kind) ?? [];
          hits.push(number);
          kinds.set(kind, hits);
        } else {
          const hits = views.get(view ?? "")!;
          hits.total++;
          if (isCheckProposal(prevention)) hits.checks++;
        }
      }
    }
  }

  const refs = prNumbers(incomplete.sort((a, b) => a - b));
  const lines = [
    `main への直近 ${pulls.length} 件のマージで、検査の担当のレビュー ${counted} 件を集計しました。`,
    `項目の抜け ${incomplete.length} 件${refs ? "（" + refs + "）" : ""}`,
  ];
  if (incomplete.length) {
    lines.push("該当するレビューの本文に抜けた項目だけを足すと、集計できます。先週も抜けがあったときは、検査の担当が防ぎ方を考える Issue を立ててください。");
  }
  if (incompleteWithFindings.length) {
    const affected = prNumbers(incompleteWithFindings.sort((a, b) => a - b));
    lines.push(`指摘ありのレビューのうち ${incompleteWithFindings.length} 件（${affected}）に項目の抜けがあるため、指摘 0 件の観点は候補に挙げません。`);
  }
  if (unclassified) lines.push(`「観点: なし」で種類の記載がない ${unclassified} 件は種類別に数えていません。`);
  if (!counted) lines.push("集計できるレビューがないため、指摘の件数から候補を出せません。");
  if (counted < minReviewsForRemoval) {
    lines.push(`指摘 0 件の観点を候補に挙げるには、あと ${minReviewsForRemoval - counted} 件のレビューが必要です。`);
  }
  const suggestions: string[] = [];
  for (const [kind, hits] of kinds) {
    if (hits.length < 2) continue;
    const label = kind.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    suggestions.push(`足す・直す候補　<code>${label}</code> が ${hits.length} 件（${prNumbers(hits)}）`);
  }
  const canSuggestRemoval = counted >= minReviewsForRemoval && !incompleteWithFindings.length;
  for (const [id, { total, checks }] of views) {
    if (!total && canSuggestRemoval) suggestions.push(`消す・まとめる候補　${id} は指摘 0 件`);
    if (total && checks === total) suggestions.push(`検査に上げる候補　${id} の ${total} 件すべてに「検査にする」と記載`);
  }
  if (views.size > 8) suggestions.push(`まとめ直す候補　観点が ${views.size} 個あるため、group と目次を検討`);
  if (suggestions.length) lines.push("", "次の候補をまとめて検討してください。", "",
    ...suggestions.map(item => "- " + item));
  else if (counted) lines.push("候補はありません。");
  const summary: string[] = [];
  if (incomplete.length) summary.push(`レビューの項目の抜け ${incomplete.length} 件`);
  if (suggestions.length) summary.push(`観点の見直しの候補 ${suggestions.length} 件`);
  if (!counted) summary.push("未集計　レビューの指摘件数に基づく観点の見直し");
  return { summary, details: lines.join("\n") };
}

export function weeklyViewpoints(commit: string, api: Api = github) {
  const heading = "## 観点の見直し\n\n";
  try {
    const checked = candidates(commit, api);
    return { summary: checked.summary, details: heading + checked.details };
  } catch {
    // 途中まで読んだ件数を表示せず、点検時間の記録は残す。
    return {
      summary: ["未集計　レビューの項目の抜けと観点の見直し"],
      details: heading + "観点かレビューの一覧を取得できなかったため未集計です。対象の commit と gh の認証・通信を確認してください。",
    };
  }
}
