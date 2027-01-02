import type { GitHubPull } from "../../modules/github/responses.ts";
import type { readDecision } from "../../modules/issue-pr/public.ts";
import type { Turn } from "../../modules/merge/public.ts";
import type { Pull } from "../../modules/roadmap/public.ts";
import { localDate } from "../../modules/github/dates.ts";

export type Place = "管理者の対応待ち" | "検査・レビュー中" | "作業中" | "ほかの作業待ち";
type Placed = { place: Place; reason: string; related: Pull[] };
type OpenPull = Pull & Pick<ReturnType<typeof readDecision>, "merge" | "before"> & { turn: Turn };

// 下書きなら、待っている理由を「準備中」と最終更新日で包む。
export function withDraft(pr: GitHubPull, reason: string) {
  if (pr.state === "closed" || pr.draft !== true) return reason;
  const date = Date.parse(pr.updated_at);
  const updated = Number.isFinite(date) ? localDate(date) + " JST" : "確かめられない";
  return `準備中（${reason}、最終更新日 ${updated}）`;
}

// 開いている PR を、上から順に最初に当てはまった 1 か所に入れる。自動マージの理由は変えないよう、turn とは分ける。
export function place(pulls: OpenPull[], all: Map<number, Pull>): Map<number, Placed> {
  const own = new Map(pulls.map(p => [p.number, ownReason(p, all)]));
  return new Map(pulls.map(p => {
    const reason = own.get(p.number);
    if (reason) return [p.number, reason];
    // 下書きどうしの Stacked PR はまとめて外すので、ほかが下書きであることだけでは待たない。
    const unready = pulls.filter(other => other.number !== p.number && other.stack && other.stack.id === p.stack?.id &&
      (own.get(other.number) || (other.draft && !p.draft)));
    if (unready.length) return [p.number, { place: "ほかの作業待ち", reason: "一緒にマージする PR", related: unready }];
    if (p.draft) return [p.number, { place: "作業中", reason: p.turn.label, related: [] }];
    return [p.number, { place: "管理者の対応待ち", reason: "マージ", related: [] }];
  }));
}

function ownReason(p: OpenPull, all: Map<number, Pull>): Placed | undefined {
  const { kind, label, failed = [] } = p.turn;
  const working = (reason: string): Placed => ({ place: "作業中", reason, related: [] });
  if (kind === "author") return working(label);
  // cross-review は、レビューがまだないだけでも失敗になる。
  const broken = failed.filter(name => name !== "cross-review");
  if (broken.length) return working(withDraft(p, `検査 ${broken.map(name => `\`${name}\``).join("、")} が失敗`));
  if (kind !== "manager" && kind !== "draft") {
    return { place: "検査・レビュー中", reason: failed.length ? withDraft(p, "レビュー待ち") : label, related: [] };
  }
  const before = p.before.flatMap(n => all.get(n) ?? []);
  if (before.some(other => other.state === "closed" && !other.merged_at)) return working("本文の直し待ち");
  // Stacked PR は一番上からまとめてマージするので、下の PR が開いているのがふつう。
  const open = before.filter(other => other.state === "open" &&
    !(p.stack && other.stack?.id === p.stack.id && other.stack.position < p.stack.position));
  if (open.length) return { place: "ほかの作業待ち", reason: "先に入れる PR", related: open };
  if (p.merge !== "よい") return working(`本文の「マージしてよいか」が「${p.merge}」`);
}
