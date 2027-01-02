// whyline 自身の dev/ が使ってよい関数。ほかのファイルは、この一覧にないものを dev/ から使わない。
export { withCheckPage } from "./browser.ts";
export type { Report } from "./check.ts";
export { compareEntries, nodes, type Entries, type EntryDiff } from "./entries.ts";
export { checksLevel, decisionsLevel, figure, group, level, named, type Level } from "./figure.ts";
export { parseScript, readSource } from "./source.ts";
export { headings, lostChecks, pendingMarker, weakened, type Change, type Places } from "./weakened.ts";
