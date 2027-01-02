/** 「要点」の図の段。利用者に近い順。note は、触れた段の名前の下に出す説明。図を作る側と、ページを調べる側で使う。 */
export const levels = {
  interface: { name: "インターフェース", note: "使う人が触れる所" },
  behavior: { name: "動き", note: "whyline がすること" },
  checks: { name: "検査", note: "自動の検査と、人の点検" },
  decisions: { name: "要件と決定", note: "約束と、その理由" },
};
export type LevelKey = keyof typeof levels;
export const levelNames = Object.values(levels).map(({ name }) => name);
