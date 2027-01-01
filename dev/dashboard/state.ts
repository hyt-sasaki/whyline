import { validId } from "../github/responses.ts";
import { pages } from "../roadmap/roadmap.ts";
import type { Dashboard } from "./data.ts";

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
export type Previous = Snapshot | null | "invalid";

export async function previous(now: number, request = fetch): Promise<Previous> {
  // 直前に公開できたページを基準にする。認証情報や PR 由来の URL は渡さない。
  const response = await request(`${pages}state.json?t=${now}`, {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`前回の state.json を取得できません（HTTP ${response.status}）。`);
  // 受信の失敗は次の実行で再試行する。受信できた内容が壊れていたら、今回の状態で置き換える。
  const body = await response.text();
  let state: Snapshot;
  try {
    state = JSON.parse(body);
  } catch {
    return "invalid";
  }
  if (state?.version !== 1 || typeof state.generatedAt !== "string" ||
      ![state.closed, state.merged, state.ready].every(ids => Array.isArray(ids) && ids.every(validId))) {
    return "invalid";
  }
  // snapshot と同じ UTC 表記に戻し、Date.parse が翌月に補正する日付も除く。
  const time = Date.parse(state.generatedAt);
  if (!Number.isFinite(time) || time > now || new Date(time).toISOString() !== state.generatedAt) return "invalid";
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
