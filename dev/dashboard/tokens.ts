// 1. 元の値。明暗で別の値が必要な色も、ここにまとめる。
const primitives = `
  --white: #ffffff;
  --gray-25: #f8f9fb; --gray-50: #f1f3f7; --gray-75: #eef0f4; --gray-100: #e4e8ef;
  --gray-125: #dce3ee; --gray-150: #cdd4df; --gray-200: #c5cedb; --gray-300: #b5bfce;
  --gray-500: #596373; --gray-550: #4e5866; --gray-600: #4b5565; --gray-900: #161b22;
  --slate-50: #eef2f8; --slate-200: #b4bfcf; --slate-300: #909cb0; --slate-550: #3b4658;
  --slate-600: #394457; --slate-650: #28303e; --slate-700: #272f3d; --slate-750: #202632;
  --slate-800: #1d222c; --slate-850: #151921; --slate-950: #0f1217;
  --blue-50: #eaf0fd; --blue-300: #82a7ff; --blue-600: #2451c7; --blue-950: #1c2944;
  --green-50: #e7f4ed; --green-300: #70e2aa; --green-700: #17613c; --green-950: #142a21;
  --amber-50: #fdf1d9; --amber-300: #f5c669; --amber-700: #804b00; --amber-950: #2c2210;
  --red-50: #fceae8; --red-200: #ff9a91; --red-300: #ff8672; --red-600: #b93420;
  --red-700: #9e1b12; --red-950: #311a1a;
  --size-1: 1px; --size-2: 2px; --size-3: 3px; --size-4: 4px; --size-5: 5px; --size-6: 6px;
  --size-7: 7px; --size-8: 8px; --size-10: 10px; --size-11: 11px; --size-12: 12px;
  --size-13: 13px; --size-14: 14px; --size-16: 16px; --size-18: 18px; --size-20: 20px;
  --size-22: 22px; --size-24: 24px; --size-32: 32px; --size-40: 40px;
  --size-72: 72px; --size-215: 215px; --size-250: 250px; --size-260: 260px;
  --size-320: 320px; --size-560: 560px; --size-1200: 1200px;
`;

// 2. 意味。明暗で変えるのは色の参照先だけ。
const light = `
  --bg: var(--gray-25); --surface: var(--white); --surface-sub: var(--gray-50);
  --line: var(--gray-100); --line-strong: var(--gray-150);
  --text: var(--gray-900); --text-2: var(--gray-600); --text-3: var(--gray-500);
  --accent: var(--blue-600); --accent-bg: var(--blue-50);
  --ok: var(--green-700); --ok-bg: var(--green-50);
  --warn: var(--amber-700); --warn-bg: var(--amber-50);
  --bad: var(--red-700); --bad-bg: var(--red-50);
  --miss: var(--gray-550); --miss-bg: var(--gray-75);
  --bar-plan: var(--gray-200); --bar-rest: var(--gray-125); --today: var(--red-600);
`;
const dark = `
  --bg: var(--slate-950); --surface: var(--slate-850); --surface-sub: var(--slate-800);
  --line: var(--slate-700); --line-strong: var(--slate-600);
  --text: var(--slate-50); --text-2: var(--slate-200); --text-3: var(--slate-300);
  --accent: var(--blue-300); --accent-bg: var(--blue-950);
  --ok: var(--green-300); --ok-bg: var(--green-950);
  --warn: var(--amber-300); --warn-bg: var(--amber-950);
  --bad: var(--red-200); --bad-bg: var(--red-950);
  --miss: var(--gray-300); --miss-bg: var(--slate-750);
  --bar-plan: var(--slate-550); --bar-rest: var(--slate-650); --today: var(--red-300);
`;
const scale = `
  --type-label: var(--size-11); --type-note: var(--size-12); --type-body: var(--size-13);
  --type-heading: var(--size-16); --type-title: var(--size-20);
  --hairline: var(--size-1); --stroke: var(--size-2);
  --space-xxs: var(--size-2); --space-xs: var(--size-4); --space-sm: var(--size-6);
  --space-md: var(--size-8); --space-lg: var(--size-10); --space-xl: var(--size-12);
  --gutter: var(--size-14); --inset: var(--size-16); --section-gap: var(--size-20);
  --radius-sm: var(--size-3); --radius-md: var(--size-6); --radius-lg: var(--size-8);
  --radius-panel: var(--size-10); --button-inset: var(--size-5); --row-inset: var(--size-7);
  --page-padding: var(--size-24); --page-end: var(--size-40); --page-end-small: var(--size-32);
  --block-start: var(--size-18); --block-end: var(--size-22);
  --page-max: var(--size-1200); --name-width: var(--size-215); --counts-width: var(--size-250);
  --track-small: var(--size-72); --request-title: var(--size-260); --request-why: var(--size-320);
  --week-width: var(--size-560);
`;

// 3. 部品。色と文字の大きさは意味を通して参照する。
const components = `
  --bar-active: var(--accent); --bar-height: var(--space-xl); --bar-radius: var(--radius-sm);
  --action-text: var(--text-2); --action-size: var(--type-note); --action-bg: var(--surface-sub);
  --panel-bg: var(--surface); --panel-radius: var(--radius-panel);
  --focus-ring: var(--stroke) solid var(--accent); --rule: var(--hairline) solid var(--line);
`;

export const compactWidth = "860px";
export const tokens = `:root {${primitives}${light}${scale}${components}}
@media (prefers-color-scheme: dark) { :root {${dark}} }`;
