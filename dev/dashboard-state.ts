import { pages, validId } from "./roadmap.ts";
import type { Dashboard } from "./dashboard-data.ts";

// Pages に置くのは比較に使う公開番号と時刻だけ。API の応答は保存しない。
export function snapshot(data: Dashboard) {
  return {
    version: 1, generatedAt: new Date(data.now).toISOString(),
    closed: data.issues.filter(i => i.state === "closed").map(i => i.number),
    merged: data.pulls.filter(p => p.merged_at).map(p => p.number),
    ready: data.ready.map(i => i.number),
  };
}
export type Snapshot = ReturnType<typeof snapshot>;

export async function previous(now: number, request = fetch): Promise<Snapshot | null> {
  // 直前に公開できたページを基準にする。認証情報や PR 由来の URL は渡さない。
  const response = await request(`${pages}state.json?t=${now}`, {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`前回の state.json を取得できません（HTTP ${response.status}）。`);
  const state = await response.json() as Snapshot;
  if (state?.version !== 1 || typeof state.generatedAt !== "string" || !(Date.parse(state.generatedAt) <= now) ||
      ![state.closed, state.merged, state.ready].every(ids => Array.isArray(ids) && ids.every(validId))) {
    throw new Error("前回の state.json の形式か時刻が不正です。Pages の公開内容を確認してください。");
  }
  return state;
}

export function changes(data: Dashboard, before: Snapshot) {
  const closed = new Set(before.closed);
  const merged = new Set(before.merged);
  const ready = new Set(before.ready);
  return {
    closed: data.issues.filter(i => i.state === "closed" && !closed.has(i.number)),
    merged: data.pulls.filter(p => p.merged_at && !merged.has(p.number)),
    ready: data.ready.filter(i => !ready.has(i.number)),
  };
}
