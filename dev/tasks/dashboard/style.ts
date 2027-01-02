import { compactWidth, tokens } from "./tokens.ts";

export const legend = {
  all: "すべて", bottleneck: "ボトルネック", ready: "着手できる", path: "いちばん長い待ちの順番",
  later: "後回しでよい", cycle: "循環",
};

export const styles = `${tokens}
* { box-sizing:border-box; min-width:0; }
:root {
  color-scheme:light dark; background:var(--bg); color:var(--text);
  font-family:"Noto Sans CJK JP","Hiragino Sans",system-ui,-apple-system,sans-serif;
  font-size:var(--type-body); line-height:1.5; font-variant-numeric:tabular-nums;
}
body,h1,h2,p,ul,ol { margin:0; }
main { max-width:var(--page-max); margin:0 auto; padding:var(--page-padding) var(--page-padding) var(--page-end); overflow-wrap:anywhere; }
a { color:var(--accent); text-decoration:none; }
a:hover { text-decoration:underline; }
a:focus-visible,summary:focus-visible,label:focus-within { outline:var(--focus-ring); outline-offset:var(--stroke); border-radius:var(--radius-md); }
h1 { font-size:var(--type-title); letter-spacing:-.015em; margin-bottom:var(--gutter); }
h1 a { color:inherit; }
h2 { font-size:var(--type-heading); letter-spacing:-.01em; }
small,.muted,legend,.guide,.slice-head,footer { color:var(--text-3); font-size:var(--type-note); }
small { display:block; }
code { font-size:inherit; background:var(--surface-sub); border-radius:var(--radius-sm); padding:0 var(--space-xxs); }
ul,ol { padding:0; list-style:none; }
summary { cursor:pointer; }
.top-strip,#requests,.lane,.deep section:not(.lanes) { background:var(--panel-bg); border-radius:var(--panel-radius); }
.top-strip,#requests { padding:var(--space-lg) var(--gutter); margin-bottom:var(--space-lg); }
.top-strip { display:flex; flex-wrap:wrap; align-items:baseline; gap:var(--space-xs) var(--block-start); color:var(--text-2); }
.top-strip strong { color:var(--text); }
.ok { color:var(--ok); }
.bad { color:var(--bad); }
#requests { padding-bottom:var(--space-xl); }
.turn-head,.turn-row,.sec-top,.rm-drawer-head,footer { display:flex; flex-wrap:wrap; align-items:center; }
.turn-head { gap:var(--space-sm) var(--inset); margin-bottom:var(--space-xs); }
.turn-head h2 { font-size:var(--type-body); }
.rm-iss-btn,.closed summary {
  color:var(--action-text); background:var(--action-bg); font-size:var(--action-size); font-weight:600;
  border-radius:var(--radius-md); padding:var(--button-inset) var(--space-lg);
}
.turn-row,.more summary { border-top:var(--rule); padding:var(--row-inset) 0; }
.turn-row { align-items:baseline; gap:var(--space-xxs) var(--space-xl); }
.turn-row a { flex:1 1 var(--request-title); color:var(--text); font-weight:600; }
.why,.more summary,.deep > summary span { font-size:var(--type-note); color:var(--text-2); }
.why { flex:1 1 var(--request-why); }
.more summary { padding-bottom:0; font-weight:600; }
.more[open] summary { padding-bottom:var(--row-inset); }
.places { margin-top:var(--space-lg); }
.places > p { color:var(--text-3); font-size:var(--type-note); padding-bottom:var(--space-xs); border-bottom:var(--rule); }
.places summary,.places .empty {
  display:grid; grid-template-columns:9em 3em minmax(0,1fr) 1em; gap:var(--space-sm); align-items:center; list-style:none; padding:var(--row-inset) 0;
}
.places summary span:first-child { font-weight:600; }
.places b { font-weight:400; }
.places .first { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:var(--type-note); }
.places summary::after { content:"＋"; grid-area:1 / 4; justify-self:end; color:var(--text-2); }
.places details[open] > summary::after { content:"−"; }
.places .turn-row { margin-left:var(--space-xl); }

.block { padding:var(--block-start) 0 var(--block-end); border-top:var(--rule); }
.sec-top,.rm-drawer-head { justify-content:space-between; gap:var(--space-sm) var(--inset); }
.sec-top span,.rm-right,.rm-drawer { font-size:var(--type-note); color:var(--text-3); }
.guide { margin:var(--space-md) 0; }
.compact-only { display:none; }
.roadmap { display:grid; gap:var(--space-xxs); }
.rm-item:not(:last-child),.deep { border-bottom:var(--rule); }
.rm-item > details[open] { background:var(--panel-bg); border-radius:var(--radius-lg); }
.rm-top,.rm-body { display:grid; align-items:center; }
.rm-top {
  grid-template-columns:minmax(0,1fr) var(--counts-width); gap:var(--space-sm);
  list-style:none; padding:var(--button-inset) var(--space-sm);
}
.rm-top::-webkit-details-marker,.deep section summary::-webkit-details-marker,.places summary::-webkit-details-marker,.lane summary::-webkit-details-marker { display:none; }
.rm-body { grid-template-columns:var(--name-width) minmax(0,1fr); gap:var(--space-xl); padding:var(--space-sm); border-radius:var(--radius-md); }
.rm-body:hover { background:var(--surface-sub); }
.rm-code { color:var(--text-3); margin-right:var(--space-md); }
.rm-track,.rm-bar,.rm-fill { height:var(--bar-height); border-radius:var(--bar-radius); }
.rm-track { display:block; position:relative; background:var(--surface-sub); }
.rm-bar { position:absolute; background:var(--bar-plan); }
.rm-bar.active { background:var(--bar-rest); }
.rm-fill { display:block; background:var(--bar-active); }
.rm-now { position:absolute; inset-block:calc(-1 * var(--button-inset)); border-left:var(--stroke) solid var(--today); }
.rm-delta {
  grid-area:2 / 1 / 3 / -1; display:flex; flex-wrap:wrap; gap:var(--space-xxs) var(--space-xl);
  padding-left:calc(var(--name-width) + var(--space-xl) + var(--space-sm));
  color:var(--text-2); font-size:var(--type-note);
}
.rm-delta b { color:var(--text); }
.rm-rest { font-size:var(--type-note); padding:0 var(--space-sm) var(--space-md) calc(var(--name-width) + var(--space-xl) + var(--space-sm) * 2); }
.rm-rest summary { width:fit-content; color:var(--accent); font-weight:600; }
.rm-rest li { padding:var(--space-md) 0; border-top:var(--rule); }
.rm-rest summary + ul { margin-top:var(--space-xs); }
.rm-rest p { color:var(--text-2); }
.rm-rest li li { border:0; color:var(--text-2); padding:var(--space-xxs) 0 0 var(--inset); }
.burnup {
  margin:0; padding:var(--space-xl) var(--gutter); border-top:var(--rule);
  color:var(--text-2); font-size:var(--type-note);
}
.burnup > svg,.burnup figcaption { display:block; max-width:var(--week-width); margin:auto; }
.burnup .total { color:var(--text); }
.burnup .counted { color:var(--accent); }
.burnup .key { font-weight:700; font-size:var(--type-body); }
.burnup text,.burnup circle { fill:currentColor; }
.burnup .grid { stroke:var(--line-strong); }
.burnup .rest { fill:var(--bar-rest); }
.burnup polyline { fill:none; stroke:currentColor; stroke-width:var(--stroke); vector-effect:non-scaling-stroke; }
.burnup .deadline { color:var(--today); }
.burnup .deadline line { stroke:currentColor; stroke-dasharray:5 3; stroke-width:var(--stroke); }
.burnup strong { display:block; color:var(--warn); }
.burnup .limit { color:var(--bad); stroke-dasharray:5 3; }
#limits > div { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-xl); }
.limit-trend { padding:var(--space-md) 0 0; border:0; }
.deep > summary .bad { color:var(--bad); }
.limit-trend polygon { shape-rendering:crispEdges; }
.limit-trend figcaption { margin-bottom:var(--space-md); }
.rm-right { display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; gap:var(--space-xxs) var(--space-lg); padding-right:var(--space-xs); }
.rm-due { color:var(--today); font-weight:600; }
.rm-due.done { color:var(--ok); }
.rm-req.active { font-weight:700; color:var(--text); }
.rm-iss-btn { display:inline-flex; align-items:center; gap:var(--button-inset); color:var(--text); }
.rm-chev { font-size:var(--type-label); }
.rm-zero { padding:var(--button-inset) var(--space-lg); }
[open] > .rm-top .rm-iss-btn,.rm-top:focus-visible .rm-iss-btn,input:checked+span { background:var(--accent-bg); color:var(--accent); }
[open] > .rm-top .rm-chev { transform:rotate(90deg); }
.rm-drawer { padding:var(--space-md) var(--gutter) var(--gutter); border-top:var(--rule); }
.rm-drawer-head { color:var(--text-2); margin-bottom:var(--space-sm); }
.rm-drawer li { padding:var(--space-sm) var(--space-xxs); }
.rm-drawer li + li { border-top:var(--rule); }
.rm-drawer li a { color:var(--text); }
.closed summary { width:fit-content; margin-top:var(--space-md); }
.closed li a { color:var(--text-3); }
.turn-row a:hover,.rm-drawer a:hover { color:var(--accent); }

#capabilities fieldset { align-items:center; margin:var(--space-lg) 0; }
#capabilities legend { font-weight:600; color:var(--text-2); }
#capabilities label span { background:var(--panel-bg); }
#capabilities input:checked+span { color:var(--accent); background:var(--accent-bg); }
.cap-count { margin-left:var(--space-xs); }
.cap-guide { color:var(--text-2); font-size:var(--type-note); margin-top:var(--space-md); }
.cap-scroll { overflow-x:auto; margin-top:var(--space-md); scroll-padding-inline-start:12em; }
.cap-scroll:focus-visible,.cap-detail:focus-visible { outline:var(--focus-ring); outline-offset:var(--stroke); }
.cap-scroll table { min-width:53em; max-width:none; margin:0; }
.cap-scroll th,.cap-scroll td { vertical-align:middle; padding:var(--space-xs); }
.cap-scroll th:first-child { width:12em; position:sticky; left:0; z-index:1; background:var(--bg); }
.cap-scroll th { padding-block:var(--space-lg); font-size:var(--type-note); }
.cap-scroll td { color:var(--text-3); }
.cap-cell {
  display:block; border-radius:var(--radius-md); padding:var(--space-lg) var(--space-xxs);
  font-size:var(--type-note); text-wrap:balance;
}
.cap-cell b { font-size:var(--type-body); margin-right:var(--space-xs); }
.cap-cell small { color:inherit; font-size:var(--type-label); }
.cap-scroll td[colspan] span { position:sticky; left:12em; display:inline-block; }
.cap-scroll td[colspan] a { text-align:left; padding-inline:var(--space-md); }
#capabilities .untested,#capabilities .failed { color:var(--bad); background:var(--bad-bg); }
#capabilities .pending,#capabilities .waiting { color:var(--warn); background:var(--warn-bg); }
#capabilities .manual { color:var(--accent); background:var(--accent-bg); }
#capabilities .planned { color:var(--miss); background:var(--miss-bg); }
#capabilities .passed { color:var(--ok); background:var(--ok-bg); }
.cap-detail:not(:target) { display:none; }
.cap-detail,.cap-none { background:var(--panel-bg); padding:var(--inset); margin-top:var(--space-lg); border-radius:var(--panel-radius); }
.cap-detail { scroll-margin-top:var(--gutter); }
.cap-detail h3 { margin:0; font-size:var(--type-heading); }
.cap-detail li { margin-top:var(--space-xl); padding-top:var(--space-xl); border-top:var(--rule); }
.cap-detail p,.cap-detail small { margin-top:var(--space-xs); }
.cap-detail code { display:inline-block; max-width:100%; margin-top:var(--space-xxs); color:var(--text-2); }
.cap-detail .badge { margin-left:var(--space-xs); }

#deep > h2 { margin-bottom:var(--space-xl); }
.deep { padding:var(--space-lg) var(--space-xxs); }
.deep > summary b { margin-right:var(--space-xl); }
.deep section,.deep .note,#premises h2 { margin-top:var(--space-xl); }
.deep section:not(.lanes),.lane { padding:var(--space-xl); }
.deep section h2,#premises h2 { font-size:var(--type-body); }
.deep p,#premises p { color:var(--text-2); font-size:var(--type-note); margin-top:var(--space-md); }
.deep ul { margin:var(--space-md) 0 var(--space-xl); }
.deep ul li + li { margin-top:var(--space-md); }
.lanes { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-xl); }
.lane h2,#changes h2 { margin-bottom:var(--space-md); }
.deep details,.deep .empty { border-top:var(--rule); }
.deep details > summary,.deep .empty {
  display:grid; gap:var(--space-sm); align-items:center; list-style:none; padding:var(--space-md) 0;
}
.deep details > summary::after { content:"＋"; justify-self:end; color:var(--text-2); }
.deep details[open] > summary::after { content:"−"; }
.lane summary,.lane .empty { grid-template-columns:3em 4.3em 1fr 1em; }
.lane details:first-of-type b,.blue,.badge.blue { color:var(--accent); }
.lane .first { text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
.lane summary span:first-child,.empty,.first { color:var(--text-2); }
.deep .note > summary { display:flex; justify-content:space-between; font-weight:600; }
#slices summary,.slice-head {
  display:grid; grid-template-columns:2.3em 2.5em minmax(0,1fr) repeat(3,3.2em) 1em;
  gap:var(--space-xs); align-items:center; text-align:center; font-size:var(--type-note);
}
#slices summary b,.slice-head span:first-child { text-align:left; }
#slices summary .muted { white-space:nowrap; }
.slice-head { padding:var(--row-inset) 0; }
.slice-head span:first-child { grid-column:span 2; }
.bar {
  display:flex; height:var(--gutter); border-radius:var(--bar-radius); overflow:hidden; align-items:center;
  line-height:1; font-size:var(--type-label); color:var(--text-2);
}
.bar i { height:100%; background:var(--text-2); }
.bar i+i { background:var(--accent); }
.bar i:last-child { background:var(--bar-rest); }
#changes summary,#changes .empty { grid-template-columns:1fr auto 1em; }
#changes summary::after { grid-area:1 / 3; }
#changes summary .first { grid-column:1 / -1; font-size:var(--type-note); }
details[open] > summary .first { display:none; }

#tree .route { padding:var(--space-xl); background:var(--surface-sub); margin-top:var(--space-md); }
fieldset { border:0; padding:0; margin:var(--inset) 0; display:flex; flex-wrap:wrap; gap:var(--space-sm); }
legend { padding:0; margin-bottom:var(--space-md); }
label { cursor:pointer; position:relative; }
input { position:absolute; opacity:0; }
fieldset label span { display:block; font-size:var(--type-note); padding:var(--space-sm) var(--space-lg); border:var(--rule); border-radius:var(--section-gap); }
input:checked+span { border-color:var(--accent); }
#tree li { border-top:var(--rule); padding:var(--space-lg) 0 var(--space-lg) calc(var(--level) * var(--inset)); }
#tree li div { position:relative; padding-left:var(--gutter); }
#tree li div::before {
  position:absolute; content:""; left:0; top:.5em; width:var(--row-inset); height:var(--row-inset);
  border-left:var(--hairline) solid var(--text-3); border-bottom:var(--hairline) solid var(--text-3);
}
.badge { display:inline-block; padding:var(--hairline) var(--space-sm); color:var(--text-2); background:var(--surface-sub); font-size:var(--type-label); border-radius:var(--radius-sm); }
.badge.bottleneck { color:var(--warn); background:var(--warn-bg); }
.badge.cycle { color:var(--bad); background:var(--bad-bg); }
.badge.path { border:var(--hairline) solid var(--line-strong); }
.no-results { display:none; }
#tree ol:empty+.no-results { display:block; }
${Object.keys(legend).filter(key => key !== "all").map(key => `
#tree:has(input[value="${key}"]:checked) li:not(.${key}) { display:none; }
#tree:has(input[value="${key}"]:checked) li.${key} { padding-left:0; }
#tree:has(input[value="${key}"]:checked) ol:not(:has(li.${key}))+.no-results { display:block; }`).join("")}
table { width:100%; max-width:var(--week-width); table-layout:fixed; border-collapse:collapse; text-align:center; margin-top:var(--space-md); }
th,td { border-bottom:var(--rule); padding:var(--space-md) var(--space-xs); vertical-align:top; }
th { font-size:var(--type-note); }
th:first-child { text-align:left; }
thead { color:var(--text-2); }
#premises > summary { font-weight:600; }
footer { gap:var(--space-md); margin-top:var(--block-end); }
@media(max-width:${compactWidth}) {
  main { padding:var(--inset) var(--gutter) var(--page-end-small); }
  .wide-only,.rm-now,.planned .rm-track,.planned .rm-due,.planned .rm-remaining { display:none; }
  .compact-only { display:inline; }
  .places summary { grid-template-columns:9em minmax(0,1fr) 1em; row-gap:var(--space-xxs); }
  .places summary .first { grid-column:1 / -1; }
  .places summary::after { grid-area:1 / 3; }
  .places .turn-row { margin-left:0; }
  .rm-top { grid-template-columns:auto minmax(0,1fr) auto; }
  .rm-body,.rm-right { display:contents; }
  .rm-item:not(.planned) .rm-name { grid-column:span 2; }
  .rm-item:not(.planned) .rm-req { grid-area:1 / 3; }
  .rm-track { grid-column:1 / -1; }
  .rm-delta { grid-row:auto; padding-left:0; gap:var(--space-xxs) var(--space-md); }
  .rm-rest { padding-left:var(--space-sm); }
  .rm-bar { display:block; position:static; min-width:100%; }
  .rm-iss-btn,.rm-zero { justify-self:start; white-space:nowrap; }
  .planned .rm-top { grid-template-columns:minmax(0,1fr) auto auto; }
  summary.rm-top:hover { background:var(--surface-sub); border-radius:var(--radius-md); }
  .lane summary,.lane .empty { grid-template-columns:1fr auto 1em; gap:var(--space-xxs); }
  .lane summary .first { grid-column:1 / -1; font-size:var(--type-note); }
  .lane summary::after { grid-area:1 / 3; }
  #limits > div { grid-template-columns:1fr; }
  .lanes { gap:var(--space-md); }
  .lane { padding:var(--space-md); }
  #slices summary,.slice-head { grid-template-columns:2em 3em minmax(0,1fr) repeat(3,3em) 1em; gap:var(--space-xxs); font-size:var(--type-label); }
  #tree li { padding-left:calc(var(--level) * var(--space-md)); }
  th,td { padding:var(--space-md) var(--hairline); font-size:var(--type-note); }
  thead th,table small { font-size:var(--type-label); }
  th:first-child { width:16%; }
}
`;
