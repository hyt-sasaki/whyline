import { base, pinnedIssue, validId, type Issue } from "../roadmap/roadmap.ts";
import type { Dashboard } from "./data.ts";
import { day, localDate, localTime } from "./weeks.ts";
import { changes, type Previous } from "./state.ts";
import { styles, legend } from "./style.ts";

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

type Item = Issue | Dashboard["pulls"][number];
function link(item: Item, title = true) {
  if (!validId(item.number)) throw new Error("リンクの番号が不正です。");
  const pr = "turn" in item;
  return `<a href="${base}/${pr ? "pull" : "issues"}/${item.number}">${pr ? "PR " : ""}#${item.number}${title ? " " + escape(item.title) : ""}</a>`;
}

function withTurn(item: Item) {
  if (!("turn" in item) || item.turn.kind === "closed") return link(item);
  const closes = item.closes.map(n => `#${n}`).join("、");
  return `${link(item)}<small>${escape(item.turn.label)}${closes ? ` ・ マージで閉じる ${closes}` : ""}</small>`;
}

function list(items: string[]) {
  return items.length ? `<ul>${items.map(s => `<li>${s}</li>`).join("")}</ul>` : '<p class="muted">該当なし</p>';
}

function headline(d: Dashboard) {
  const due = d.board.stages[0].due;
  const remaining = d.slices.filter(s => s.parent.state === "open").length;
  const days = (Date.parse(due) - Date.parse(localDate(d.now))) / day;
  if (!Number.isFinite(days)) return `M1 の期日は未定で、残り ${remaining} スライスのペースは算出できません。`;
  const until = days < 0 ? `M1 の期日を ${-days} 日過ぎ` :
    days === 0 ? "M1 の期日は今日で" : `M1 の期日まであと <strong>${days} 日</strong>`;
  if (!remaining) return `${until}、全スライスが完了しました。`;
  if (days <= 0) return `${until}、残りは ${remaining} スライスです。`;
  const pace = Math.ceil(remaining * 10 / days) / 10;
  return `${until}、<span class="remaining">残り ${remaining} スライスを終えるには</span><br>1 日 <strong>${pace} 件</strong>のペースが必要です。`;
}

function laneRow(label: string, items: Item[], unit: string) {
  const summary = `<span>${label}</span><b>${items.length} ${unit}</b>`;
  if (!items.length) return `<div class="empty">${summary}</div>`;
  return `<details><summary>${summary}<span class="first">#${items[0].number} ${escape(items[0].title)}</span></summary>
    ${list(items.map(withTurn))}</details>`;
}

function overview(d: Dashboard) {
  const lanes = d.lanes.slice(0, 2).map(lane => `<article class="lane"><h2>${lane.name}</h2>
    ${laneRow("いま", lane.now, "PR")}${laneRow("次", lane.next, "件")}${laneRow("待ち", lane.waiting, "件")}
    </article>`);
  const unassigned = d.lanes[2];
  const rest = [...unassigned.now, ...unassigned.next, ...unassigned.waiting];
  const unknown = d.pulls.filter(p => !p.turn.active && p.turn.kind === "unknown");
  return `<header><a class="brand" href="${base}"><svg width="34" height="25" viewBox="0 0 34 25" aria-hidden="true">
    <path fill="none" stroke="currentColor" stroke-width="2" d="M4 5v4q0 4 5 4h7q5 0 5-5V5m-7 8q5 0 7 7h9"/>
    <circle cx="4" cy="5" r="3"/><circle cx="21" cy="5" r="3"/><circle cx="30" cy="20" r="3"/></svg>whyline</a>
    <span>ロードマップ</span><time>${localTime(d.now)}</time></header>
    <div class="intro"><p>期日 ${escape(d.board.stages[0].due)}　/　M1 ・ ${escape(d.board.stages[0].goal.title)}</p>
    <h1>${headline(d)}</h1></div>
    <a class="turn" href="#requests"><strong>管理者の番</strong><span>判断 ${d.decisions.length} 件</span>
    <span>マージ待ち ${d.mergeable.length} 件</span><b aria-hidden="true">↓</b></a>
    <section class="lanes" aria-label="2 本の流れ">${lanes.join("")}</section>
    ${rest.length ? `<details class="note"><summary>マイルストーン未設定　${rest.length} 件</summary>${list(rest.map(withTurn))}</details>` : ""}
    ${d.drafts.length ? `<details class="note"><summary>止まっている下書き　${d.drafts.length} 件</summary>${list(d.drafts.map(withTurn))}</details>` : ""}
    ${unknown.length ? `<details class="note"><summary>状態を確かめられない PR　${unknown.length} 件</summary>${list(unknown.map(withTurn))}</details>` : ""}
    <nav><a href="#slices">スライス</a><a href="#changes">前回から</a><a href="#tree">依存の木</a><a href="#weeks">週ごとの指標</a></nav>`;
}

function sliceRows(d: Dashboard) {
  const rows = d.slices.map(({ name, parent, total, completed, working, todo, children }) => {
    const segments = [completed, working, todo].map(n => `<i style="flex:${n}"></i>`).join("");
    const items = children.map(i => {
      const state = i.state === "closed" ? "完了" : d.active.has(i.number) ? "作業中" : "未着手";
      const prs = d.linked(i.number).map(p =>
        `${link(p, false)}（${escape(p.turn.label)}）`);
      return `<span class="badge">${state}</span> ${link(i)}${prs.length ? `<div>${prs.join(" ")}</div>` : ""}`;
    });
    return `<details data-slice="${name}"><summary><b>${name}</b><span class="muted">#${parent.number}</span>
      <span class="bar" aria-hidden="true">${total ? segments : "子なし"}</span>
      <span aria-label="完了 ${completed} 件">${completed}</span><span class="blue" aria-label="作業中 ${working} 件">${working}</span>
      <span aria-label="未着手 ${todo} 件">${todo}</span></summary>
      <p>親　${link(parent)}</p>${total ? list(items) : "<p>子 Issue はありません。</p>"}</details>`;
  });
  const m1 = d.board.stages[0];
  const stages = d.board.stages.map(s => `<a href="${base}/milestone/${s.number}">M${s.number}</a> ${escape(s.goal.title)}
    <small>${escape(s.goal.status)} ・ 完了 ${s.closed} / ${s.total} 件 ・ 期日 ${escape(s.due)}</small>`);
  return `<section id="slices"><h2>M1 のスライス</h2><p class="muted">M1 の Issue は ${m1.total} 件中 ${m1.closed} 件が完了。各行で子と PR を確認できます。</p>
    <div class="slice-head"><span>親 Issue</span><span>子 Issue の内訳</span><span>完了</span><span>作業中</span><span>未着手</span></div>
    ${rows.join("")}<details class="note"><summary>全 6 段階の進み具合</summary>${list(stages)}</details></section>`;
}

function since(d: Dashboard, before: Previous) {
  const title = '<section id="changes"><h2>前回からの変化</h2>';
  if (before === null) return `${title}<p>前回の状態がありません。次回の公開から比較します。</p></section>`;
  if (before === "invalid") return `${title}<p>前回の状態を読めなかったので、今回は比較していません。</p></section>`;
  const diff = changes(d, before);
  return `${title}<p class="muted">${localTime(Date.parse(before.generatedAt))} との比較</p>
    ${laneRow("閉じた Issue", diff.closed, "件")}${laneRow("マージした PR", diff.merged, "件")}
    ${laneRow("着手できるようになった Issue", diff.ready, "件")}</section>`;
}

function requests(d: Dashboard) {
  const decisions = d.decisions.map(i => {
    const first = (i.body ?? "").replace(/<!--[^]*?(?:-->|$)/g, "").trim().split(/\r?\n\s*\r?\n/)
      .find(p => !/^#{1,6}\s+[^\n]+$/.test(p));
    return `${link(i)}<p>${escape(first ?? "本文なし")}</p>`;
  });
  return `<section id="requests"><h2>管理者の番</h2><h3>判断する Issue　${decisions.length} 件</h3>${list(decisions)}
    <h3>マージ待ちの PR　${d.mergeable.length} 件</h3>${list(d.mergeable.map(p => link(p)))}
    <small>main に競合なくマージでき、現 head の検査とレビューが通り、未解決のスレッドがなく、必須の資料がそろった PR を表示します。</small></section>`;
}
function dependencies({ tree, active }: Dashboard) {
  const { path, nodes, bottlenecks } = tree;
  const number = (id: number) => link(nodes.get(id)!.issue, false);
  const longest = path.map(number).join(" → ") || "該当なし";
  const rows = tree.rows.map(({ id, depth }) => {
    const n = nodes.get(id)!;
    const flags = {
      bottleneck: bottlenecks.includes(id), ready: n.ready, path: path.includes(id),
      later: !n.children.length && n.issue.milestone?.number !== 1, cycle: n.cycle,
    };
    const tags = (Object.keys(flags) as (keyof typeof flags)[]).filter(k => flags[k]);
    const labels = tags.map(k => `<span class="badge ${k}">${legend[k]}${k === "bottleneck" ? ` ・ 子孫 ${n.descendants} 件` : ""}</span>`);
    if (active.has(id)) labels.push('<span class="badge blue">作業中</span>');
    const parents = n.blockedBy.length ? `<small>${n.blockedBy.map(number).join("、")} の完了待ち</small>` : "";
    return `<li class="${tags.join(" ")}" data-issue="${id}" style="--level:${Math.min(depth, 6)}">
      <div>${link(n.issue)} ${labels.join(" ")}${parents}</div></li>`;
  });
  const controls = Object.entries(legend).map(([key, name]) => `<label><input type="radio" name="filter" value="${key}"${key === "all" ? " checked" : ""}><span>${name}</span></label>`);
  return `<section id="tree"><h2>依存の木</h2><p>先に終える Issue から、完了を待つ Issue の順に並べています。</p>
    <div class="route"><b>出口 #43 までの最長の道</b>　${longest}</div>
    <fieldset><legend>凡例で絞り込む</legend>${controls.join("")}</fieldset>
    <ol>${rows.join("")}</ol><p class="no-results">該当なし</p>
    <details class="note"><summary>依存と着手の数え方</summary>
    <p>開いている Issue のうち固定 Issue を除き、GitHub の blocked_by と本文の「Blocked by #番号」の行を合わせます。複数の親を持つ Issue は一度だけ表示し、待っている相手をすべて示します。</p>
    <p>子孫は同じ Issue を一度だけ数え、3 件以上の上位 5 件をボトルネックとします。同数なら番号の小さい順です。循環を除いた経路のうち、出口 #43 までの最長の道を 1 本示します。ほかの Issue が待っておらず M1 に属さないものは後回しにできます。</p>
    <p>「いま」は開いている下書き以外の PR です。その「対象の Issue」に Closes や Refs で挙がる Issue を作業中とします。次は依存先がすべて閉じた Issue で、作業中・判断待ち・先送り・子のあるスライスを除き、priority:high を先に並べます。待ちは作業中を除く依存先の完了待ちです。PR は対象 Issue の分類が一致すればそれに従い、それ以外は PR のマイルストーンを使います。</p>
    </details></section>`;
}

function health(d: Dashboard) {
  const measure = (value: number | null) => value === null ? "—" : value.toFixed(1);
  const rows = d.weekly.map(w => `<tr><th scope="row">${w.start.slice(5).replace("-", "/")}<small>〜${w.end.slice(5).replace("-", "/")}</small></th>
    <td>${measure(w.days)}<small>${w.samples} 件</small></td>
    <td>${measure(w.average)}<small>${w.pulls} PR</small></td>
    <td>${measure(w.oldest)}</td>
    <td>${w.seeds ? `${Math.round(w.converted / w.seeds * 100)}%<small>${w.converted} / ${w.seeds} 件</small>` : "—"}</td></tr>`);
  return `<section id="weeks"><h2>ループの健康状態</h2>
    <p>日本時間で月曜から日曜までの 4 週です。今週は生成時刻までを集計します。</p>
    <table><thead><tr><th>週</th><th>マージまで<br>中央値（日）</th><th>レビュー<br>平均（回）</th><th>判断待ち<br>最長（日）</th><th>種の<br>マージ率</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table>
    <p class="muted">「—」は対象なし、または計測に必要な情報がありません。実測の 0 と区別しています。</p>
    <details class="note"><summary>週ごとの 4 指標とペースの数え方</summary>
      <p>PR 本文の「対象の Issue」にある Closes・Fixes・Resolves・Refs で指定した同じリポジトリの Issue を関連付けます。Issue の作成から最初のマージまでの経過日数を、マージした週に 1 件ずつ数えます。</p>
      <p>その週にマージした PR ごとに、マージまでに承認・コメント・変更要求のレビューが付いたコミットを 1 往復ずつ数えます。レビューがない PR は 0 回です。コミットや提出時刻が不明なら、その週の平均は欠測です。</p>
      <p>「管理者の番」の判断と週ごとの判断待ちには kind:decision の付いた Issue を数えます。kind:deferred（先送り）も付いている場合は除きます。</p>
      <p>「判断待ち 最長」は各週末に判断を待っていた最も古い Issue の作成からの経過日数です。現在のラベルと作成・終了時刻を使うため、ラベルの変更や再開前の期間は再現できません。</p>
      <p>種は <a href="${base}/issues/126">#126</a> による昇格の印 from:seed を持つ Issue を作成週に数え、そのうち生成時までに関連 PR がマージされた割合を示します。印のない週は未計測です。</p>
      <p>経過日数は 24 時間を 1 日とします。見出しのペースは開いている親の件数を今日から期日までの日付の差で割り、小数第 1 位に切り上げます。</p>
    </details></section>`;
}

export function html(data: Dashboard, before: Previous): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>ロードマップ ・ whyline</title><style>${styles}</style></head>
  <body><main>${overview(data)}
  <div class="columns">${sliceRows(data)}<div>${since(data, before)}${requests(data)}</div></div>
  ${dependencies(data)}${health(data)}
  <footer>${localTime(data.now)} 集計　<a href="${base}/issues/${pinnedIssue}">固定 Issue #${pinnedIssue}</a> ・ <a href="${base}/blob/main/ledger/goals.cue">目標と期日</a></footer>
  </main></body></html>`;
}
