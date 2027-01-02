import type { Counts, History } from "./history.ts";
import { day } from "../../modules/github/dates.ts";

type Point = Counts & { date: string };
type Stage = Counts & { id: string; goal: { status: string }; due: string };
const short = (date: string) => date.slice(5).replace("-", "/");
const remaining = (p: Counts) => p.reqTotal - p.counted;
const signed = (n: number) => n < 0 ? "−" + -n : n > 0 ? "+" + n : "0";

function change(current: Point, points: Point[], label: string) {
  const weekAgo = Date.parse(current.date) - 7 * day;
  const before = points.find(p => Date.parse(p.date) === weekAgo);
  if (!before) return "";
  return `<span class="rm-delta"><span>7 日間</span>
    <span>${label} <b>${signed(current.counted - before.counted)}</b></span>
    <span>全体 <b>${signed(current.reqTotal - before.reqTotal)}</b></span>
    <span>残り <b>${signed(remaining(current) - remaining(before))}</b></span></span>`;
}

// 横軸は日付。読めなかった日の両側で線も塗りも分け、期日まで外挿しない。
export function burnup(stage: Stage, history: History, passed: boolean) {
  const due = Date.parse(stage.due);
  if (stage.goal.status !== "active" || !Number.isFinite(due) || new Date(due).toISOString().slice(0, 10) !== stage.due) return;
  const label = passed ? "確かめ済み" : "合否は未確認";
  const groups: Point[][] = [[]];
  let missing = 0;
  for (const { date, goals } of history.past) {
    if (!goals) {
      missing++;
      groups.push([]);
    } else {
      const counts = goals.get(stage.id);
      if (counts) groups.at(-1)!.push({ date, ...counts });
    }
  }
  const current = { date: history.date, counted: stage.counted, reqTotal: stage.reqTotal };
  groups.at(-1)!.push(current);
  const points = groups.flat();
  const first = points[0].date;
  const start = Math.min(Date.parse(first), due);
  const span = Math.max(Date.parse(current.date), due) - start;
  const x = (date: string) => span ? 10 + 86 * (Date.parse(date) - start) / span : 50;
  const max = Math.max(1, Math.ceil(Math.max(...points.map(p => p.reqTotal)) / 10)) * 10;
  const y = (n: number) => 176 - 124 * n / max;
  const grid = [0, max / 2, max].map(n => `<text x="0" y="${y(n) + 4}">${n}</text>
    <line class="grid" x1="8%" x2="99%" y1="${y(n)}" y2="${y(n)}"/>`).join("");
  // 線と帯だけを横に伸縮する。文字や点は画面の幅が変わっても同じ大きさに保つ。
  const paths = groups.filter(g => g.length > 1).map(group => {
    const total = group.map(p => `${x(p.date)},${y(p.reqTotal)}`);
    const counted = group.map(p => `${x(p.date)},${y(p.counted)}`);
    return `<polygon class="rest" points="${total.join(" ")} ${counted.toReversed().join(" ")}"/>
      <polyline class="total" points="${total.join(" ")}"/>
      <polyline class="counted" points="${counted.join(" ")}"/>`;
  }).join("");
  const dots = points.map(p => {
    const name = p === current ? label : "合否は未確認";
    const r = p === current ? 4 : 2.5;
    return `<g><title>${p.date}　全体 ${p.reqTotal}　${name} ${p.counted}　残り ${remaining(p)}</title>
      <circle class="total" cx="${x(p.date)}%" cy="${y(p.reqTotal)}" r="${r}"/>
      <circle class="counted" cx="${x(p.date)}%" cy="${y(p.counted)}" r="${r}"/></g>`;
  }).join("");
  const tick = (date: string, text: string, top: boolean) => {
    const position = x(date);
    const anchor = position > 80 ? "end" : position < 20 ? "start" : "middle";
    return `<text x="${position}%" y="${top ? 39 : 198}" text-anchor="${anchor}">${text}</text>`;
  };
  const chart = `<figure class="burnup">
    <svg width="100%" height="206" role="img" aria-label="要件の推移。最新の ${current.date} は全体 ${current.reqTotal} 件、${label} ${current.counted} 件、残り ${remaining(current)} 件。期日 ${stage.due}">
      <g class="key">
        <text x="1%" y="16" class="total">全体 ${current.reqTotal}</text>
        <text x="50%" y="16" text-anchor="middle" class="counted">${label} ${current.counted}</text>
        <text x="99%" y="16" text-anchor="end">残り ${remaining(current)}</text>
      </g>
      ${grid}
      <svg width="100%" height="206" viewBox="0 0 100 206" preserveAspectRatio="none">${paths}</svg>
      <g class="deadline">${tick(stage.due, "期日 " + short(stage.due), true)}
        <line x1="${x(stage.due)}%" x2="${x(stage.due)}%" y1="46" y2="180"/></g>
      ${dots}
      ${x(current.date) - x(first) > 32 ? tick(first, short(first), false) : ""}
      ${tick(current.date, "最新 " + short(current.date), false)}
    </svg>
    <figcaption>2 本の線の間が残りの要件です。${passed ? "過去の点では" : ""}テストと規則の合否は未確認です。${passed ? "" : "人が確かめた要件も分子に含みます。"}
      ${missing ? `<strong>${missing} 日分を読めませんでした。</strong>` : ""}
      ${history.truncated ? "<strong>#85 のマージまで履歴をたどれないため、最新の点だけを表示します。</strong>" : ""}
    </figcaption></figure>`;
  return { chart, delta: change(current, points, label) };
}
