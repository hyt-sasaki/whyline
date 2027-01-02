import type { Dashboard } from "./data.ts";
import { escape } from "../../modules/github/markup.ts";
import type { MainCheck, Requirement } from "./progress.ts";
import { localTime } from "../../modules/github/dates.ts";

type State = Requirement["state"];
type Item = Requirement & { stage: string };
const unassigned = "割り当てなし";
const priority = ["untested", "pending", "manual", "tested", "confirmed", "planned"] as const;

export function cellState(items: Pick<Requirement, "state">[]) {
  return priority.find(state => items.some(r => r.state === state))!;
}

function labels(check: MainCheck) {
  const tested = check.status === "成功" ? ["確かめ済み（テストか規則）", "passed"] :
    check.status === "失敗" ? ["テストか規則あり・main の検査が失敗", "failed"] : ["テストか規則あり・結果待ち", "waiting"];
  return {
    untested: ["未テスト", "untested"], pending: ["実装待ち", "pending"], manual: ["手動確認", "manual"],
    tested, confirmed: ["人が確かめた", "passed"], planned: ["未実装", "planned"],
  } satisfies Record<State, string[]>;
}

// 1 件は「すべて」「目的だけ」「状態だけ」「目的と状態」の 4 通りに含まれる。
// それぞれの件数と色を生成時に決め、絞り込み時は該当する組だけを CSS で表示する。
function filters(item: Item) {
  return ["all-any", item.stage + "-any", "all-" + item.state, item.stage + "-" + item.state];
}

function groups(items: Item[]) {
  const result = new Map<string, Item[]>();
  for (const item of items) {
    for (const key of filters(item)) {
      if (!result.has(key)) result.set(key, []);
      result.get(key)!.push(item);
    }
  }
  return result;
}

export function capabilities({ board, requirements, assignments, head, check }: Dashboard) {
  const { conditions, places } = assignments;
  const entries = [...assignments.entries.keys(), unassigned];
  const names = labels(check);
  const stages = new Map<string, string>(board.stages.map(s => [s.id, s.code]));
  const items = requirements.map(r => ({ ...r, stage: stages.get(r.goal) ?? "other" }));
  const goals = ["all", ...stages.values()];
  const totals = groups(items);
  const details: string[] = [];

  function cell(entry: string, column: number, reqs: Item[]) {
    const other = entry === unassigned;
    const start = other ? `<td colspan="${conditions.length}">` : "<td>";
    if (!reqs.length) return start + "—</td>";
    const id = `cap-${entries.indexOf(entry)}-${column}`;
    const title = other ? entry : entry + " ・ " + conditions[column];
    const sets = groups(reqs);
    const links = [...sets].map(([key, subset]) => {
      const state = cellState(subset);
      const [label, tone] = names[state];
      const count = subset.filter(r => r.state === state).length;
      const total = count === subset.length ? `${count} 件` : `${subset.length} 件中 ${count} 件`;
      const summary = count !== subset.length || label.includes("・") ? `<small>${label.replace("・", "・<br>")}</small>` : label;
      return `<a href="#${id}" class="cap-view ${key} cap-cell ${tone}"><span><b>${total}</b> ${summary}</span></a>`;
    });
    const rows = reqs.map(r => {
      const [label, tone] = names[r.state];
      const evidence = r.files.map(file => `<code>${escape(file)}</code>`);
      if (r.state === "confirmed") evidence.unshift(`<code>${escape(r.goal)}</code> の confirmed に記録`);
      return `<li class="cap-view ${filters(r).join(" ")}"><b>${escape(r.id)}</b> ・ ${escape(r.stage)}
        <span class="badge ${tone}">${label}</span><p>${escape(r.statement)}</p>
        <small>${evidence.join(" ") || "対応するテスト・規則のファイルなし"}</small></li>`;
    });
    details.push(`<article id="${id}" class="cap-view ${[...sets.keys()].join(" ")} cap-detail" tabindex="-1">
      <div class="sec-top"><h3>${escape(title)}</h3><a href="#capabilities">地図に戻る</a></div>
      <ul>${rows.join("")}</ul></article>`);
    return `${start}<span class="cap-empty">—</span>${links.join("")}</td>`;
  }

  const byEntry = Map.groupBy(items, item => places.get(item.id)?.entry ?? unassigned);
  const rows = entries.flatMap(entry => {
    const members = byEntry.get(entry);
    if (!members) return [];
    const cells = entry === unassigned ? cell(entry, 0, members) : conditions.map((condition, col) =>
      cell(entry, col, members.filter(r => places.get(r.id)!.condition === condition))).join("");
    return [`<tr class="cap-view ${[...groups(members).keys()].join(" ")}"><th scope="row">${escape(entry)}</th>${cells}</tr>`];
  });

  const purposes = goals.map(goal => `<label><input type="radio" name="purpose" id="cap-${goal}" value="${goal}"${goal === "all" ? " checked" : ""}><span>${goal === "all" ? "すべて" : goal}</span></label>`);
  const states = (["any", ...priority] as const).map(state => {
    const label = state === "any" ? "すべて" : names[state][0];
    const counts = goals.map(goal => `<b class="cap-count ${goal}">${totals.get(goal + "-" + state)?.length ?? 0}</b>`);
    return `<label><input type="radio" name="state" id="cap-${state}" value="${state}"${state === "any" ? " checked" : ""}><span>${label} ${counts.join("")}</span></label>`;
  });
  const css = goals.map(goal => {
    // M1.5 の点を、CSS がクラスの区切りと読まないようにする。
    const name = goal.replace(".", "\\.");
    const selected = `#capabilities:has(#cap-${name}:checked)`;
    return `${selected} .cap-count:not(.${name}) { display:none; }
      main:has(#cap-${name}:checked) [data-stage="${goal}"] .rm-name { color:var(--accent); text-decoration:underline; }
      ${["any", ...priority].map(state => {
        const key = name + "-" + state;
        const empty = totals.has(goal + "-" + state) ? ".cap-none" : ".cap-scroll";
        return `${selected}:has(#cap-${state}:checked) :is(.cap-view:not(.${key}), td:has(.${key}) .cap-empty, ${empty}) { display:none; }`;
      }).join("\n")}`;
  }).join("\n");

  const at = check.at === null ? "" : " ・ " + localTime(check.at);
  const note = check.status === "成功" ? "" : "（テストと規則の合否は未確認）";
  const body = `<section id="capabilities" class="block" tabindex="-1">
    <div class="sec-top"><h2>できること地図</h2><span>入口と分類は推定</span></div>
    <p class="cap-guide">main ${escape(head.slice(0, 7))} ・ 検査${check.status}${at}${note}</p>
    <fieldset><legend>目的</legend>${purposes.join("")}</fieldset>
    <fieldset><legend>状態</legend>${states.join("")}</fieldset>
    <p class="cap-guide">地図では要件と仕様を別々に数えます。マスを押すと詳細に移ります。<span class="compact-only">地図は横に動かせます。</span></p>
    <div class="cap-scroll" tabindex="0" role="region" aria-label="入口と受け入れ条件ごとの要件と仕様の数">
      <table><thead><tr><th scope="col">入口</th>${conditions.map(c => `<th scope="col">${escape(c)}</th>`).join("")}</tr></thead>
      <tbody>${rows.join("")}</tbody></table>
    </div>
    <p class="cap-none">該当する要件や仕様はありません。</p>
    ${details.join("")}
  </section>`;
  return { body, css };
}
