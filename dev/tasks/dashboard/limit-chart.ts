import type { LimitPoint, LimitTrend } from "./limits.ts";

const short = (date: string) => date.slice(5).replace("-", "/");
// 読めなかった日と、上限がまだない日には、描くものがない。
const known = (n: number | null | undefined) => typeof n === "number";

// 余裕がなくなったことは、色だけでなく文字でも伝える。
export function margin({ points }: LimitTrend) {
  const { value, limit } = points.at(-1)!;
  if (!known(value) || limit === null) return '<span class="bad">読めませんでした</span>';
  if (!known(limit)) return "上限なし";
  const rest = limit - value;
  return rest > 0 ? `余裕 ${rest} 行` : `<span class="bad">${rest ? `超過 ${-rest}` : "余裕 0"} 行</span>`;
}

export function limitChart(trend: LimitTrend) {
  const { name, points } = trend;
  const last = points.at(-1)!;
  const start = Date.parse(points[0].date);
  const span = Date.parse(last.date) - start;
  const x = (p: LimitPoint) => span ? 10 + 86 * (Date.parse(p.date) - start) / span : 50;
  const numbers = points.flatMap(p => [p.value, p.limit]).filter(known);
  const max = Math.max(1, Math.ceil(Math.max(0, ...numbers) / 10)) * 10;
  const y = (n: number) => 116 - 100 * n / max;
  // 目盛りの文字が重なるときは、上限を優先する。
  const ticks = [0, ...(known(last.limit) ? [last.limit] : [])];
  if (ticks.every(n => y(n) - y(max) > 14)) ticks.push(max);
  // 読めない日をまたぐ線は引かない。上限は、変わった日に段になる。
  const lines = points.slice(1).map((b, i) => {
    const a = points[i];
    const [from, to] = [x(a), x(b)];
    const values = known(a.value) && known(b.value) ? [y(a.value), y(b.value)] : undefined;
    const limit = known(a.limit) && known(b.limit) ? [y(a.limit), y(b.limit)] : undefined;
    const room = values && limit && Math.min(...values) >= limit[0];
    return (room ? `<polygon class="rest" points="${from},${limit[0]} ${to},${limit[0]} ${to},${values[1]} ${from},${values[0]}"/>` : "") +
      (limit ? `<polyline class="limit" points="${from},${limit[0]} ${to},${limit[0]} ${to},${limit[1]}"/>` : "") +
      (values ? `<polyline class="counted" points="${from},${values[0]} ${to},${values[1]}"/>` : "");
  }).join("");
  const text = (n: number | null | undefined) => n === null ? "読めません" : n === undefined ? "なし" : `${n} 行`;
  const dots = points.filter(p => known(p.value)).map(p => `<g><title>${p.date}　${text(p.value)}　上限 ${text(p.limit)}</title>
      <circle class="counted" cx="${x(p)}%" cy="${y(p.value!)}" r="${p === last ? 4 : 2.5}"/></g>`).join("");
  const missing = points.filter(p => p.value === null || p.limit === null).length;
  return `<figure class="burnup limit-trend"><figcaption><b>${name}</b> <span class="muted">SPEC-tbfe</span>
      <p><b class="counted">${text(last.value)}</b>　上限 ${text(last.limit)}　${margin(trend)}</p></figcaption>
    <svg width="100%" height="146" role="img" aria-label="${name} の行数の推移。最新の ${last.date} は ${text(last.value)}、上限 ${text(last.limit)}">
      ${ticks.map(n => `<text x="0" y="${y(n) + 4}">${n}</text><line class="grid" x1="8%" x2="99%" y1="${y(n)}" y2="${y(n)}"/>`).join("")}
      <svg width="100%" height="146" viewBox="0 0 100 146" preserveAspectRatio="none">${lines}</svg>
      ${dots}
      ${span ? `<text x="10%" y="138">${short(points[0].date)}</text>` : ""}<text x="99%" y="138" text-anchor="end">最新 ${short(last.date)}</text>
    </svg>${missing ? `<strong>${missing} 日分を読めませんでした。</strong>` : ""}</figure>`;
}
