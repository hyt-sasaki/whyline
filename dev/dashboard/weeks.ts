import type { Issue } from "../github/responses.ts";
import type { Pull } from "../roadmap/roadmap.ts";

export const day = 86_400_000;
const jst = 9 * 3_600_000;
export const localDate = (time: number) => new Date(time + jst).toISOString().slice(0, 10);
export const localTime = (time: number) => new Date(time + jst).toISOString().slice(0, 16).replace("T", " ") + " JST";
export const labeled = (issue: Issue, name: string) => issue.labels.some(label => label.name === name);
export const isDeferred = (issue: Issue) => labeled(issue, "kind:deferred");
// ラベルの付け替え中は、いまの判断にも過去の週の判断待ちにも先送りを含めない。
export const needsDecision = (issue: Issue) => labeled(issue, "kind:decision") && !isDeferred(issue);

function median(days: number[]) {
  if (!days.length) return null;
  days.sort((a, b) => a - b);
  const i = Math.floor(days.length / 2);
  return days.length % 2 ? days[i] : (days[i - 1] + days[i]) / 2;
}

// 今週を含む 4 週。JST の月曜 0 時を含め、翌週の月曜 0 時を含めない。
export function weeks(now: number, issues: Issue[], pulls: Pull[], reviews: (merged: Pull[]) => number | null) {
  const today = Date.parse(localDate(now));
  const monday = today - jst - ((new Date(today).getUTCDay() + 6) % 7) * day;
  const firstMerge = new Map<number, number>();
  for (const pr of pulls) {
    if (!pr.merged_at) continue;
    const merged = Date.parse(pr.merged_at);
    if (merged > now) continue;
    for (const n of pr.targets) {
      if (merged < (firstMerge.get(n) ?? Infinity)) firstMerge.set(n, merged);
    }
  }

  return Array.from({ length: 4 }, (_, i) => {
    const start = monday - (3 - i) * 7 * day;
    const end = Math.min(start + 7 * day, now + 1);
    const within = (t: number) => t >= start && t < end;
    const days: number[] = [];
    const pending: number[] = [];
    let seeds = 0;
    let converted = 0;
    for (const issue of issues) {
      const created = Date.parse(issue.created_at);
      const merged = firstMerge.get(issue.number);
      if (merged !== undefined && within(merged) && created <= merged) days.push((merged - created) / day);
      // 過去のラベル履歴は使わない。現在のラベルと作成・終了時刻から各週末の待ちを復元する。
      if (needsDecision(issue) && created < end &&
          (issue.state === "open" || (issue.closed_at && Date.parse(issue.closed_at) >= end))) {
        pending.push((end - 1 - created) / day);
      }
      if (labeled(issue, "from:seed") && within(created)) {
        seeds++;
        if (merged !== undefined && created <= merged) converted++;
      }
    }
    const merged = pulls.filter(p => p.merged_at && within(Date.parse(p.merged_at)));
    const average = reviews(merged);
    return {
      start: localDate(start), end: localDate(end - 1), days: median(days), samples: days.length,
      average, pulls: merged.length, oldest: pending.length ? Math.max(...pending) : null, seeds, converted,
    };
  });
}
