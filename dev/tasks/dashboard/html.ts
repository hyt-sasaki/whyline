import { validId, type Issue } from "../../modules/github/responses.ts";
import { webUrl } from "../../modules/github/web.ts";
import { stackPosition } from "../../modules/merge/public.ts";
import { pinnedIssue } from "../../modules/roadmap/public.ts";
import type { Dashboard } from "./data.ts";
import { day, localDate, localTime } from "../../modules/github/dates.ts";
import { styles, legend } from "./style.ts";
import { capabilities } from "./capabilities.ts";
import { burnup } from "./burnup.ts";
import { limitChart, margin } from "./limit-chart.ts";
import { remaining, type Requirement } from "./progress.ts";
import { escape, inline } from "../../modules/github/markup.ts";

type Item = Issue | Dashboard["pulls"][number];
function link(item: Item, format: "full" | "number" | "title" = "full") {
  if (!validId(item.number)) throw new Error("リンクの番号が不正です。");
  const pr = "turn" in item;
  const number = `${pr ? "PR " : ""}#${item.number}`;
  const title = inline(item.title);
  const label = format === "number" ? number : format === "title" ? title : `${number} ${title}`;
  return `<a href="${webUrl}/${pr ? "pull" : "issues"}/${item.number}">${label}</a>`;
}

function list(items: string[]) {
  return items.length ? `<ul>${items.map(s => `<li>${s}</li>`).join("")}</ul>` : '<p class="muted">該当なし</p>';
}

function headline(d: Dashboard) {
  const { due, goal } = d.board.stages[0];
  if (goal.status === "done") return "M1 は完了しました。";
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
  return `<details><summary>${summary}<span class="first">${titled(items[0])}</span></summary>
    ${list(items.map(i => link(i)))}</details>`;
}

function status(d: Dashboard) {
  const active = d.board.stages.filter(s => s.goal.status === "active").map(s => s.code);
  const at = d.check.at;
  const time = at === null ? "" : localDate(at) === localDate(d.now) ? localTime(at).slice(11, 16) : localTime(at);
  const result = d.check.status === "失敗" ? "bad" : d.check.status === "成功" ? "ok" : "muted";
  return `<header><h1><a href="${webUrl}">whyline</a> ロードマップ</h1></header>
    <div class="top-strip" role="group" aria-label="現在の状態">
    <strong>${active.length ? active.join("・") + " 進行中" : "進行中の目的なし"}</strong>
    <span>動く：${d.commands.map(escape).join(" / ")}</span>
    <span class="${result}">main check ${d.check.status}${time ? " " + time : ""}</span></div>`;
}

function requests(d: Dashboard) {
  const decision = d.decisions.map(i => {
    const first = (i.body ?? "").replace(/<!--[^]*?(?:-->|$)/g, "").trim().split(/\r?\n\s*\r?\n/)
      .find(p => !/^#{1,6}\s+[^\n]+$/.test(p));
    return `<li class="turn-row">${link(i, "title")}<span class="why">判断：${inline(first || "本文なし")}（#${i.number}）</span></li>`;
  });
  const merge = d.queue.map(p => {
    const waits = p.waits.map(n => link(d.byId.get(n) ?? d.pulls.find(q => q.number === n)!, "number") + (p.targets.includes(n) ? " の続き" : "")).join("、");
    const targets = p.targets.map(id => {
      const stage = d.board.stages.find(s => s.number === d.byId.get(id)?.milestone?.number);
      return `${stage ? stage.code + "。" : ""}#${id}${p.closes.includes(id) ? " が閉じる" : " が進む"}`;
    });
    return `<li class="turn-row">${link(p, "title")}<span class="why">マージ${stackPosition(p)}：${targets.join("、") || "main に反映"}${waits ? `。${waits}${waits.endsWith("き") ? "" : " "}が待っている` : ""}（#${p.number}）</span></li>`;
  });
  const items = [...merge, ...decision];
  return `<section id="requests">
    <div class="turn-head"><h2>管理者の対応待ち ${items.length} 件</h2><span>マージ ${merge.length}・判断 ${decision.length}</span></div>
    ${items.length ? `<ul>${items.slice(0, 3).join("")}</ul>` : ""}
    ${items.length > 3 ? `<details class="more"><summary>ほか ${items.length - 3} 件</summary><ul>${items.slice(3).join("")}</ul></details>` : ""}
    <div class="places"><p>ほかの開いている PR</p>${others.map(name => placeRow(d, name)).join("")}</div>
    </section>`;
}

const others = ["検査・レビュー中", "作業中", "ほかの作業待ち"] as const;
const titled = (item: Item) => `${inline(item.title)}（#${item.number}）`;

function placeRow(d: Dashboard, name: (typeof others)[number]) {
  const pulls = d.inPlace(name);
  const summary = `<span>${name}</span><b>${pulls.length} 本</b>`;
  if (!pulls.length) return `<div class="empty">${summary}</div>`;
  const rows = pulls.map(p => {
    const related = p.related.map(other => `「${inline(other.title)}」（#${other.number}）`).join("、");
    const cycle = p.cycle ? ' <strong class="badge cycle">先に入れる PR が循環している</strong>' : "";
    const category = d.category(p);
    return `<li class="turn-row">${link(p, "title")}<span class="why">${inline(p.reason)}${related ? "：" + related : ""}（${category ? category + "。" : ""}#${p.number}）${cycle}</span></li>`;
  });
  return `<details><summary>${summary}<span class="first">${titled(pulls[0])}</span></summary><ul>${rows.join("")}</ul></details>`;
}

type Stage = Dashboard["board"]["stages"][number];

// 画面案の短い見出しと棒の幅（共通軸に対する割合）。開始位置は after の全ての先行目的が終わる所。
const goals: Record<Stage["code"], readonly [name: string, width: number]> = {
  "M1": ["定義ファイルと検査", 38], "M1.5": ["ほかのリポジトリで使う", 12], "M2": ["状態遷移の宣言・検査", 16],
  "M3": ["コード劣化の定期見直し", 12], "M4": ["用語ずれと教訓の検査", 13], "M5": ["既存コードへの導入", 10],
  "M6": ["必要な所だけ検査を増やす", 22],
};

function milestoneDate(s: Stage, now: number) {
  if (s.goal.status === "done") return { marker: "", due: '<span class="rm-due done">完了</span>' };
  const today = localDate(now);
  const days = (Date.parse(s.due) - Date.parse(today)) / day;
  if (s.number !== 1 || !Number.isFinite(days)) return { marker: "", due: "" };
  const when = days < 0 ? `${-days} 日超過` : days === 0 ? "今日" : days === 1 ? "明日" : `あと ${days} 日`;
  const duration = Number(/^(\d+)\s*週間/.exec(s.budget)?.[1]) * 7;
  const fraction = duration > 0 ? Math.max(0, Math.min(1, 1 - days / duration)) : null;
  const marker = fraction === null ? "" :
    `<span class="rm-now" title="今日 ${today}" style="left:${fraction * 100}%"></span>`;
  const due = `<span class="rm-due">期日 ${escape(s.due.slice(5).replace("-", "/"))}（${when}）</span>`;
  return { marker, due };
}

function stageIssues(s: Stage) {
  const rows = (state: Issue["state"]) => list(s.assigned.filter(i => i.state === state).map(i =>
    `${link(i)}${i.labels.map(l => ` <span class="badge">${escape(l.name)}</span>`).join("")}`));
  return `<div class="rm-drawer">
    <div class="rm-drawer-head"><a href="${webUrl}/milestone/${s.number}">${s.code}　${escape(s.goal.title)}</a>
    <span>開いている Issue ${s.total - s.closed} 件</span></div>
    ${rows("open")}
    ${s.closed ? `<details class="closed"><summary>完了した Issue ${s.closed} 件</summary>${rows("closed")}</details>` : ""}
    </div>`;
}

const reasons = {
  pending: "実装待ち", manual: "人の確認待ち", untested: "テストがない", planned: "未実装", tested: "", confirmed: "",
} satisfies Record<Requirement["state"], string>;
const reason = (r: Requirement) =>
  `<span class="badge">${r.mark === "undecided" ? "未決" : reasons[r.state]}</span>`;

// 進行中の目的だけに、分母から分子を引いた数の要件を、文を先にして並べる。
function rest(d: Dashboard, s: Stage) {
  const items = s.goal.status === "active" ? remaining(d.requirements, s.id) : [];
  if (!items.length) return "";
  const statement = (r: Requirement) => `${escape(r.statement)}（${escape(r.id)}）`;
  return `<details class="rm-rest"><summary>残りの要件 ${items.length} 件</summary><ul>${items.map(({ requirement, own, specs }) =>
    `<li>${statement(requirement)}${own ? `<div>${reason(requirement)}</div>` : ""}${specs.length
      ? `<p>終わっていない仕様 ${specs.length} 件</p><ul>${specs.map(r => `<li>${reason(r)} ${statement(r)}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ul></details>`;
}

function roadmap(d: Dashboard, dates: ReturnType<typeof milestoneDate>[]) {
  const ends = new Map<string, number>();
  const passed = d.check.status === "成功";
  const rows = d.board.stages.map((s, i) => {
    const { marker, due } = dates[i];
    const [name, width] = goals[s.code];
    const start = Math.max(0, ...s.after.map(id => ends.get(id) ?? NaN));
    if (!Number.isFinite(start)) throw new Error(`${s.code} の after と表示順を確認してください。`);
    ends.set(s.id, start + width);
    const fraction = s.reqTotal ? s.counted / s.reqTotal : 0;
    const active = s.goal.status === "active";
    const bar = `<span class="rm-track" aria-hidden="true">
      <span class="rm-bar${active ? " active" : ""}" style="left:${start}%;width:${width}%">
      <span class="rm-fill" style="width:${fraction * 100}%"></span>${marker}</span></span>`;
    const trend = burnup(s, d.history, passed);
    const action = s.total ? `Issue <span class="rm-remaining">残り </span>${s.total - s.closed}` : "推移を見る";
    const button = s.total || trend
      ? `<span class="rm-iss-btn"><span>${action}</span> <span aria-hidden="true" class="rm-chev">▶</span></span>`
      : '<span class="rm-zero">Issue なし</span>';
    const top = `<label class="rm-body" for="cap-${s.code}"><span class="rm-name" title="${escape(s.goal.title)}"><span class="rm-code">${s.code}</span>${name}</span>${bar}</label>
      ${trend?.delta ?? ""}
      <span class="rm-right">${due}<label class="rm-req${active ? " active" : ""}" for="cap-${s.code}">${s.counted} / ${s.reqTotal} REQ</label>${button}</span>`;
    return `<article class="rm-item${s.goal.status === "planned" ? " planned" : ""}" data-stage="${s.code}">${s.total || trend
      ? `<details><summary class="rm-top">${top}</summary>${trend?.chart ?? ""}${s.total ? stageIssues(s) : ""}</details>`
      : `<div class="rm-top">${top}</div>`}${rest(d, s)}</article>`;
  });
  const numerator = passed ? "確かめ済みの要件（REQ）" : "人が確かめた要件と、テストか規則がある要件";
  const ratio = `「${numerator} / 全部の要件」`;
  const note = passed ? "人が確かめた要件も含めます。" : "テストと規則の合否だけが未確認です。";
  const later = d.board.stages.slice(1).filter(s => s.goal.status !== "done");
  const undated = later.length && later.every(s => s.due === "未定") ? `${later[0].code}〜${later.at(-1)?.code} の期日は未定です。` : "";
  const order = dates[0].marker ? "棒は先に終える目的ほど左にあり、M1 の赤い縦線は今日です。" : "棒は先に終える目的ほど左にあります。";
  return `<section id="roadmap" class="block"><div class="sec-top"><h2>ロードマップ</h2>
    <span>全ゴール（${d.board.reqTotal} REQ）</span></div>
    <p class="guide"><span class="wide-only">数字は${ratio}、青はその割合です。</span><span class="compact-only">数字と棒は${ratio}です。</span>${note}<span class="wide-only">${order}</span>${undated}</p>
    <div class="roadmap">${rows.join("")}</div>
    <p class="cap-guide">目的名か分数で下の<a href="#capabilities">できること地図</a>を絞り込みます。Issue を押すと一覧が開きます。期日がある進行中の目的では、一覧の前に要件の推移を表示します。「残りの要件」を押すと、要件の文と残っている理由が開きます。</p></section>`;
}

function streams(d: Dashboard) {
  const lanes = d.lanes.slice(0, 2).map(lane => `<article class="lane"><h2>${lane.name}</h2>
    ${laneRow("次", lane.next, "件")}${laneRow("待ち", lane.waiting, "件")}
    </article>`);
  const unassigned = d.lanes[2];
  const rest = [...unassigned.next, ...unassigned.waiting];
  return `<section class="lanes" aria-label="2 本の流れ">${lanes.join("")}</section>
    ${rest.length ? `<details class="note"><summary>マイルストーン未設定　${rest.length} 件</summary>${list(rest.map(i => link(i)))}</details>` : ""}
    ${sliceRows(d)}`;
}

function sliceRows(d: Dashboard) {
  const rows = d.slices.map(({ name, parent, total, completed, working, todo, children }) => {
    const segments = [completed, working, todo].map(n => `<i style="flex:${n}"></i>`).join("");
    const items = children.map(i => {
      const state = i.state === "closed" ? "完了" : d.active.has(i.number) ? "作業中" : "未着手";
      const prs = d.linked(i.number).map(p =>
        `${link(p, "number")}（${escape(p.turn.label)}）`);
      return `<span class="badge">${state}</span> ${link(i)}${prs.length ? `<div>${prs.join(" ")}</div>` : ""}`;
    });
    return `<details data-slice="${name}"><summary><b>${name}</b><span class="muted">#${parent.number}</span>
      <span class="bar" aria-hidden="true">${total ? segments : "子なし"}</span>
      <span aria-label="完了 ${completed} 件">${completed}</span><span class="blue" aria-label="作業中 ${working} 件">${working}</span>
      <span aria-label="未着手 ${todo} 件">${todo}</span></summary>
      <p>親　${link(parent)}</p>${total ? list(items) : "<p>子 Issue はありません。</p>"}</details>`;
  });
  const m1 = d.board.stages[0];
  return `<section id="slices"><h2>M1 のスライス</h2><p>${headline(d)}</p><p class="muted">M1 の Issue は ${m1.total} 件中 ${m1.closed} 件が完了。各行で子と PR を確認できます。</p>
    <div class="slice-head"><span>親 Issue</span><span>子 Issue の内訳</span><span>完了</span><span>作業中</span><span>未着手</span></div>
    ${rows.join("")}</section>`;
}

function since({ changes, now }: Dashboard) {
  return `<section id="changes"><h2>24 時間の変化</h2><p class="muted">${localTime(now - day)} から集計まで</p>
    ${laneRow("閉じた Issue", changes.closed, "件")}${laneRow("マージした PR", changes.merged, "本")}
    ${laneRow("始められるようになった Issue", changes.ready, "件")}</section>`;
}

function dependencies({ tree, active, pulls, pullsAhead }: Dashboard) {
  const { path, nodes, bottlenecks } = tree;
  const number = (id: number) => link(nodes.get(id)!.issue, "number");
  const longest = path.map(number).join(" → ") || "該当なし";
  const rows = tree.rows.map(({ id, depth }) => {
    const n = nodes.get(id)!;
    const flags = {
      bottleneck: bottlenecks.includes(id), ready: n.ready, path: path.includes(id),
      later: !n.children.length && n.issue.milestone?.number !== 1, cycle: n.cycle,
    };
    const tags = (Object.keys(flags) as (keyof typeof flags)[]).filter(k => flags[k]);
    const labels = tags.map(k => `<span class="badge ${k}">${legend[k]}${k === "bottleneck" ? ` ・ この Issue の先で待っている Issue ${n.descendants} 件` : ""}</span>`);
    if (active.has(id)) labels.push('<span class="badge blue">作業中</span>');
    const merges = pullsAhead(n.issue).map(ahead => link(pulls.find(p => p.number === ahead)!, "number"));
    const waits = [n.blockedBy.length ? `${n.blockedBy.map(number).join("、")} の完了待ち` : "", merges.length ? `${merges.join("、")} のマージ待ち` : ""];
    const parents = waits.some(Boolean) ? `<small>${waits.filter(Boolean).join("、")}</small>` : "";
    return `<li class="${tags.join(" ")}" data-issue="${id}" style="--level:${Math.min(depth, 6)}">
      <div>${link(n.issue)} ${labels.join(" ")}${parents}</div></li>`;
  });
  const controls = Object.entries(legend).map(([key, name]) => `<label><input type="radio" name="filter" value="${key}"${key === "all" ? " checked" : ""}><span>${name}</span></label>`);
  return `<section id="tree"><h2>Issue の依存関係</h2><p>先に終える Issue から、完了を待つ Issue の順に並べています。</p>
    <div class="route"><b>出口 #43 までの${legend.path}</b>　${longest}</div>
    <fieldset><legend>凡例で絞り込む</legend>${controls.join("")}</fieldset>
    <ol>${rows.join("")}</ol><p class="no-results">該当なし</p>
    </section>`;
}

function health(d: Dashboard) {
  const measure = (value: number | null) => value === null ? "—" : value.toFixed(1);
  const rows = d.weekly.map(w => `<tr><th scope="row">${w.start.slice(5).replace("-", "/")}<small>〜${w.end.slice(5).replace("-", "/")}</small></th>
    <td>${measure(w.days)}<small>${w.samples} 件</small></td>
    <td>${measure(w.average)}<small>${w.pulls} PR</small></td>
    <td>${measure(w.oldest)}</td></tr>`);
  return `<section id="weeks"><h2>週ごとの開発状況</h2>
    <p>日本時間で月曜から日曜までの 4 週です。今週は生成時刻までを集計します。</p>
    <table><thead><tr><th>週</th><th>マージまで<br>中央値（日）</th><th>レビュー<br>平均（回）</th><th>判断待ち<br>最長（日）</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table>
    <p class="muted">「—」は対象なし、または計測に必要な情報がありません。実測の 0 と区別しています。</p>
    </section>`;
}

function limits({ limits }: Dashboard) {
  return `<section id="limits"><p>各日の最後の <code>main</code> を、いまの数え方で数え直した値です。赤い破線は上限、間の帯は余裕です。上限を決めた日より前には、上限の線がありません。</p>
    <div>${limits.map(limitChart).join("")}</div></section>`;
}

function details(d: Dashboard) {
  const { closed, merged, ready } = d.changes;
  const days = (n: number | null) => n === null ? "—" : `${n.toFixed(1)} 日`;
  const week = `マージまで ${days(d.weekly[3].days)}（先週 ${days(d.weekly[2].days)}）・main の検査は${d.check.status}`;
  return `<section id="deep" class="block"><h2>くわしく</h2>
    <details class="deep"><summary><b>週ごとの開発状況</b><span>${week}</span></summary>${health(d)}</details>
    <details class="deep"><summary><b>適応度関数の推移</b><span>${d.limits.map(t => `${t.name} ${margin(t)}`).join("・")}</span></summary>${limits(d)}</details>
    <details class="deep" id="streams"><summary><b>次に始める Issue</b><span>本機能と開発者体験の、次・待ち</span></summary>${streams(d)}</details>
    <details class="deep"><summary><b>Issue の依存関係</b><span>どの Issue がほかを止めているか</span></summary>${dependencies(d)}</details>
    <details class="deep"><summary><b>24 時間の変化</b><span>閉じた Issue ${closed.length} 件・マージした PR ${merged.length} 本・始められるようになった Issue ${ready.length} 件</span></summary>${since(d)}</details>
    </section>`;
}

function premises(d: Dashboard, hasMarker: boolean) {
  return `<details id="premises"><summary>ページの前提と数え方</summary>
    <h2>状態と進み</h2>
    <p>このページは main の ${escape(d.head.slice(0, 7))} から作りました。時刻は日本時間です。動くコマンドは whyline の使い方に載っているものです。検査の時刻は完了時、実行中は開始時です。</p>
    <p>2026 年 12 月 28 日から、M1〜M6（M1.5 を含む）の各行では目的（GOAL）ごとの要件（REQ）の数を分母にします。要件につながる仕様（SPEC）は分母に加えず、どの要件にもつながらない仕様は 1 件ずつ数えます。ただし、自由（<code>may</code>）の仕様はどちらの場合も数えません。</p>
    <p>実装待ちの印がある要件や仕様は、検査ファイルや確認の記録があっても未完です。人が確かめる場合（<code>manual</code>）は、どれかの GOAL の <code>confirmed</code> に要件や仕様の ID が必要です。<code>test</code> と <code>rule</code> では、対応する受け入れテストか規則のファイルがあるかを調べます。</p>
    <p>仕様がつながる要件は、自由（<code>may</code>）を除くすべての仕様を確かめて初めて分子に入ります。自由の仕様でも、実装待ちか人の確認待ちなら、つながる要件は未完です。仕様で確かめる要件に専用の検査ファイルは不要ですが、要件自身にテストや規則があればそれも確かめます。未決（<code>undecided</code>）の仕様と、その仕様につながるすべての要件は未完です。</p>
    <p>ページを作った <code>main</code> のコミットで <code>check</code> が成功したときは、分子を「確かめ済み」と表示します。成功していないときも、分数と棒は変わりません。テストと規則の合否だけが未確認で、人が確かめた記録はそのままです。</p>
    <p>分数と同じ割合で棒を塗ります。Issue は残りの作業を見つけるために表示します。${hasMarker ? '<span class="wide-only">M1 の縦線は期日と予算の週数から置き、期間外では端に寄せます。</span>' : ""}</p>
    <p>「残りの要件」は、進行中の目的の行だけに出します。件数は、分数の分母から分子を引いた数です。仕様が終わっていないために残る要件には、終わっていない仕様をすべて並べます。「未決」は、内容が決まっていない仕様です。</p>
    <h2>要件の推移</h2>
    <p>#85 をマージした 2026 年 12 月 18 日から、main の履歴を第 1 親だけに沿ってたどります。日本時間で各日の最後のコミットを選び、その日の要件を分数と同じ方法で数えます。過去のコミットで要件を束ねていた見出し（旧 <code>Spec</code>）は数えません。当時の <code>check</code> の結果は調べていません。</p>
    <p>最後の点はページを作ったコミットの分数です。その日からちょうど 7 日前に点があるときだけ、棒の下に増減を示します。残りは全体から分子を引いた件数です。コミットのない日や、定義を読めなかった日に点は置きません。</p>
    <h2>できること地図</h2>
    <p>「できること地図」では要件と仕様を 1 件ずつ表示するため、合計がロードマップの分母と異なることがあります。入口と受け入れ条件の分類は推定です。対応表にないものは「割り当てなし」にまとめます。</p>
    <p>実装待ちの印があるものを除くと、<code>manual</code> のうちどれかの GOAL の <code>confirmed</code> にあるものは「人が確かめた」、残りは「手動確認」です。未決のものは、記録があっても「手動確認」です。</p>
    <p>テストか規則がある要件や仕様の色と文言は、ページを作った <code>main</code> のコミットの <code>check</code> の結果で決めます。main の検査が失敗しても、どの要件や仕様で失敗したかは分かりません。検査ファイルがない test と rule は、目的が進行中でないかコマンドがなければ未実装、それ以外は未テストです。</p>
    <p>状態が混じるマスでは、未テスト、実装待ち、手動確認、テストか規則あり、人が確かめた、未実装の順に優先し、その状態の件数を合計に添えます。</p>
    <h2>開いている PR の分け方</h2>
    <p>開いている PR を、「管理者の対応待ち」「検査・レビュー中」「作業中」「ほかの作業待ち」のどれか 1 つに入れます。「管理者の対応待ち」には、管理者がいまマージできる PR と、判断が要る Issue だけが入ります。マージを判断より上に並べます。マージは、対象の Issue が進行中のマイルストーンにあるもの、ほかの M1〜M6 にあるもの、それ以外の順に並べます。その中では、優先の印（priority:high）があるもの、マージを待っている作業が多いもの、番号の小さいものを先にします。待っている作業は、その PR か、その PR が閉じる Issue を待っている Issue と、「先に入れる PR」にその PR を挙げた PR です。Stacked PR はまとめて 1 本として並べます。</p>
    <p>修正待ち、検査の失敗、競合、資料の不足があるものと、本文の「マージしてよいか」が「よい」でないものは「作業中」です。検査やレビューの結果を待つものと、状態を確かめられないものは「検査・レビュー中」です。本文の「先に入れる PR」が開いているものと、一緒にマージする Stacked PR の準備がまだのものは「ほかの作業待ち」です。</p>
    <p>下書きは、まだマージできない PR なので「準備中」と表示します。条件がそろっていれば「作業中」に「下書きを外せる」と出します。前の PR をマージしたあと、次の PR が「管理者の対応待ち」に移るのは、ページを作り直したあとです。</p>
    <h2>依存と着手の数え方</h2>
    <p>開いている Issue のうち固定 Issue を除き、GitHub の blocked_by と本文の「Blocked by #番号」の行を合わせます。複数の親を持つ Issue は一度だけ表示し、待っている相手をすべて示します。</p>
    <p>この Issue の先で待っている Issue は、同じものを一度だけ数え、3 件以上の上位 5 件をボトルネックとします。同数なら番号の小さい順です。循環を除いた経路のうち、出口 #43 までの${legend.path}を 1 本示します。「いちばん長い」は順番に含まれる Issue の数で決め、日数は使いません。ほかの Issue が待っておらず M1 に属さないものは後回しにできます。</p>
    <p>開いている PR の「対象の Issue」に Closes や Refs で挙がる Issue を作業中とします。次は依存先がすべて閉じた Issue で、作業中・判断待ち・先送り・子のあるスライスを除き、進行中のマイルストーン、優先の印（priority:high）があるもの、番号の小さい順に並べます。進行中のマイルストーンは、目的（GOAL）の status が active のものです。待ちは作業中を除く依存先の完了待ちです。「Blocked by #番号」に書いた PR が開いている間も、次から外して待ちに入れます。</p>
    <h2>適応度関数の推移</h2>
    <p>適応度関数は、コードが決めた状態から外れていないかを数で確かめる検査です。ここには、行数の上限（SPEC-tbfe）を載せます。AGENTS.md は全部の行を、L1 は空行とコメントを除いた行を数えます。L1 はマージを止めるコードで、入口の <code>src/main.ts</code> と、分類が <code>check</code> か <code>guard</code> のツールです。</p>
    <p>要件の推移と同じ日のコミットに、最新のコミットを加えて数えます。値はどの日もいまの数え方で数え、上限はその日の受け入れテストから読みます。読めなかった日には点を置かず、前後の線をつなぎません。</p>
    <h2>24 時間の変化</h2>
    <p>集計の 24 時間前から集計までを、GitHub に記録された時刻で調べます。閉じた Issue は閉じた時刻、マージした PR はマージした時刻を使います。</p>
    <p>始められるようになった Issue は、「次に始める Issue」の「次」に並ぶもののうち、この 24 時間に作られたか、待っていた Issue がこの 24 時間に閉じたものです。ラベルを外しただけで始められるようになった Issue（判断が済んだものなど）は、時刻が GitHub の一覧にないため数えません。</p>
    <h2>週ごとの 3 指標とペースの数え方</h2>
      <p>PR 本文の「対象の Issue」にある Closes・Fixes・Resolves・Refs で指定した同じリポジトリの Issue を関連付けます。Issue の作成から最初のマージまでの経過日数を、マージした週に 1 件ずつ数えます。</p>
      <p>その週にマージした PR ごとに、マージまでに承認・コメント・変更要求のレビューが付いたコミットを 1 往復ずつ数えます。レビューがない PR は 0 回です。コミットや提出時刻が不明なら、その週の平均は欠測です。</p>
      <p>「管理者の対応待ち」の判断と週ごとの判断待ちには kind:decision の付いた Issue を数えます。kind:deferred（先送り）も付いている場合は除きます。</p>
      <p>「判断待ち 最長」は各週末に判断を待っていた最も古い Issue の作成からの経過日数です。現在のラベルと作成・終了時刻を使うため、ラベルの変更や再開前の期間は再現できません。</p>
      <p>経過日数は 24 時間を 1 日とします。M1 が終わるまで、スライスのペースは開いている親の件数を今日から期日までの日付の差で割り、小数第 1 位に切り上げます。</p>
    </details>`;
}

export function html(data: Dashboard): string {
  const dates = data.board.stages.map(s => milestoneDate(s, data.now));
  const map = capabilities(data);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>ロードマップ ・ whyline</title><style>${styles}${map.css}</style></head>
  <body><main>${status(data)}${requests(data)}${roadmap(data, dates)}${map.body}${details(data)}${premises(data, !!dates[0].marker)}
  <footer>${localTime(data.now)} 集計　<a href="${webUrl}/issues/${pinnedIssue}">固定 Issue #${pinnedIssue}</a> ・ <a href="${webUrl}/blob/main/ledger/goals.cue">目標と期日</a></footer>
  </main></body></html>`;
}
