export const legend = {
  all: "すべて", bottleneck: "ボトルネック", ready: "着手できる", path: "最長の道",
  later: "後回しでよい", cycle: "循環",
};

export const styles = `
:root {
  --ink:#20252c; --muted:#5a6370; --line:#dcdedc; --paper:#fff; --ash:#eef0ef;
  --link:#145eb2; --turn:#a53a17; --failed:#b20d25;
  font:16px/1.6 system-ui,"Noto Sans JP","Noto Sans CJK JP",sans-serif;
  color:var(--ink); background:#f6f6f3; font-variant-numeric:tabular-nums;
}
* { box-sizing:border-box; min-width:0; }
body,h1,h2,h3,p,ul,ol { margin:0; }
main { max-width:1112px; margin:0 auto; padding:0 32px; overflow-wrap:anywhere; }
a { color:var(--link); text-decoration:none; }
a:hover { text-decoration:underline; text-underline-offset:.19em; }
a:focus-visible,summary:focus-visible,label:focus-within { outline:3px double currentColor; outline-offset:3px; }
header,nav,footer,.turn,.brand { display:flex; align-items:center; }
header { gap:16px; font-size:.875rem; padding:18px 0; border-bottom:1px solid var(--ink); }
.brand { gap:8px; color:var(--ink); font-weight:800; font-size:1.3rem; letter-spacing:-.04em; }
time { margin-left:auto; }
time,small,.muted,.intro p,.slice-head,legend,footer { color:var(--muted); }
small { display:block; font-size:.82rem; }
.intro { padding:28px 0 24px; }
.intro p { font-size:.86rem; margin-bottom:8px; }
h1 { text-wrap:balance; font-size:clamp(1.4rem,3.1vw,2.15rem); line-height:1.48; letter-spacing:-.035em; font-weight:650; }
h1 strong { font-weight:850; }
.remaining { display:inline-block; }
.turn { color:var(--turn); gap:24px; background:#ffede5; border-left:4px solid currentColor; padding:12px 20px; }
.turn b { margin-left:auto; }
.lanes,.columns { display:grid; gap:20px; grid-template-columns:1fr 1fr; margin-top:20px; }
.columns { align-items:start; grid-template-columns:1.35fr 1fr; margin:0; }
section:not(.lanes),.lane { padding:22px; background:var(--paper); border:1px solid var(--line); border-radius:8px; }
section { scroll-margin-top:12px; }
h2 { font-size:1.22rem; margin-bottom:12px; line-height:1.45; }
h3 { font-size:.94rem; margin:16px 0 8px; }
section p,.note,li { font-size:.91rem; }
section p { margin:6px 0 12px; }
summary { list-style:none; cursor:pointer; }
summary::-webkit-details-marker { display:none; }
summary::after { content:"＋"; justify-self:end; font-weight:500; color:var(--muted); }
details[open] > summary::after { content:"−"; }
details, .empty { border-top:1px solid var(--line); }
summary,.empty { display:grid; align-items:center; gap:6px; padding:10px 0; font-size:.92rem; }
.lane summary,.lane .empty { grid-template-columns:3em 4.3em 1fr 1em; }
.lane details:first-of-type b,.blue,.badge.blue { color:var(--link); }
.lane summary .first { text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
.lane summary span:first-child,.empty { color:var(--muted); }
.lane details:last-child summary,.lane .empty:last-child { padding-bottom:0; }
ul,ol { list-style:none; padding:0; }
ul { margin:8px 0 12px; }
ul li+li { margin-top:10px; }
.note { margin-top:12px; }
.note summary { display:flex; justify-content:space-between; font-size:.88rem; font-weight:600; }
nav { gap:22px; margin:16px 0 22px; font-size:.9rem; }
#slices summary:not(.note summary),.slice-head {
  display:grid; grid-template-columns:2.3rem 2.5rem minmax(0,1fr) repeat(3,3.2rem) 1rem;
  gap:4px; align-items:center; text-align:center;
}
#slices summary b,.slice-head span:first-child { text-align:left; }
.slice-head { font-size:.8rem; padding:7px 0; }
.slice-head span:first-child { grid-column:span 2; }
.bar { line-height:1; display:flex; height:14px; border-radius:3px; overflow:hidden; align-items:center; font-size:.76rem; color:var(--muted); }
.bar i { height:100%; background:#414b56; }
.bar i+i { background:var(--link); }
.bar i:last-child { background:#e0e3e6; }
#slices .muted { font-size:.86rem; }
#slices details[open] p { font-size:.88rem; }
#changes summary,#changes .empty { grid-template-columns:1fr auto 1em; }
#changes summary::after { grid-area:1 / 3; }
#changes summary .first { grid-column:1 / -1; font-size:.87rem; color:var(--muted); }
details[open] .first { display:none; }
#requests,#tree,#weeks { margin-top:20px; }
#requests h2 { color:var(--turn); }
#requests li p { color:#444b53; }
#tree .route { padding:12px; background:var(--ash); font-size:.95rem; }
fieldset { border:0; padding:0; margin:18px 0; display:flex; flex-wrap:wrap; gap:6px; }
legend { font-size:.84rem; padding:0; margin-bottom:8px; }
label { cursor:pointer; position:relative; }
input { position:absolute; opacity:0; }
label span { display:block; font-size:.85rem; padding:6px 12px; border:1px solid var(--line); border-radius:20px; }
input:checked+span { background:var(--ink); color:white; border-color:var(--ink); }
#tree li { border-top:1px solid var(--line); padding:10px 0 10px calc(var(--level) * 1.4rem); }
#tree li div { position:relative; padding-left:14px; }
#tree li div::before { position:absolute; content:""; left:0; top:.5em; width:7px; height:7px; border-left:1px solid #818995; border-bottom:1px solid #818995; }
.badge { display:inline-block; padding:1px 6px; background:var(--ash); font-size:.76rem; border-radius:3px; vertical-align:1px; }
.badge.bottleneck { color:var(--turn); background:#ffede5; }
.badge.cycle { color:var(--failed); background:#ffeaed; }
.badge.path { border:1px solid var(--ink); background:none; }
.no-results { display:none; }
#tree ol:empty+.no-results { display:block; }
${Object.keys(legend).filter(key => key !== "all").map(key => `
#tree:has(input[value="${key}"]:checked) li:not(.${key}) { display:none; }
#tree:has(input[value="${key}"]:checked) li.${key} { padding-left:0; }
#tree:has(input[value="${key}"]:checked) ol:not(:has(li.${key}))+.no-results { display:block; }`).join("")}
table { width:100%; table-layout:fixed; border-collapse:collapse; text-align:right; line-height:1.45; }
th,td { border-bottom:1px solid var(--line); padding:10px 6px; vertical-align:top; }
th { font-size:.87rem; }
th:first-child { text-align:left; }
thead,td small { color:var(--muted); }
footer { flex-wrap:wrap; gap:8px; padding:22px 0 40px; font-size:.84rem; }
@media(max-width:860px) {
  .columns { grid-template-columns:1fr; }
  main { padding:0 20px; }
  .lane summary,.lane .empty { grid-template-columns:2.5em 3.5em 1fr 1em; }

}
@media(max-width:620px) {
  :root { font-size:15px; }
  main { padding:0 14px; }
  header { padding:12px 0; gap:8px; flex-wrap:wrap; font-size:.76rem; }
  .brand { font-size:1.14rem; gap:5px; }
  .brand svg { width:26px; }
  .intro { padding:18px 0; }
  .intro p { font-size:.76rem; }
  .turn { gap:10px; font-size:.88rem; padding:10px; flex-wrap:wrap; }
  .lanes { gap:8px; margin-top:12px; }
  .lane { padding:12px 10px; }
  h2 { font-size:1.1rem; margin-bottom:8px; }
  section:not(.lanes) { padding:14px; }
  .lane summary,.lane .empty { grid-template-columns:1fr auto 1em; padding:9px 0; gap:2px; }
  .lane summary .first { grid-column:1 / -1; font-size:.8rem; }
  .lane summary::after { grid-area:1 / 3; }
  .lane li { font-size:.84rem; }
  nav { gap:14px; margin:14px 0; flex-wrap:wrap; }
  #slices summary:not(.note summary),.slice-head { grid-template-columns:1.9rem 1.9rem minmax(0,1fr) repeat(3,2.7rem) 1rem; gap:2px; }
  .slice-head, #slices summary .muted { font-size:.77rem; }
  .slice-head span:nth-child(2) { font-size:.7rem; }
  #tree li { padding-left:calc(var(--level) * .65rem); }
  label span { font-size:.8rem; padding:6px 9px; }
  th,td { padding:8px 1px; font-size:.9rem; }
  thead th,table small { font-size:.74rem; }
  th:first-child { width:16%; }
  td small { margin-top:2px; }
}
`;
