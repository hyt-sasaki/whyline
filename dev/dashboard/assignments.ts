// #206 の推定。定義ファイルに入口・受け入れ条件の欄がない間は、この表だけで位置を決める。
export const categories = ["正常系", "拒否・エラー", "境界・状態", "出力・終了", "性能・制約"] as const;
const table: [string, string, string, string, string, string][] = [
  ["whyline init", "mvyg", "pap6", "bt3z", "", "w9qt"],
  ["whyline check", "t6kc gcs4 mmw4 zs6k 2cmn 26ed", "nwaz zdez", "f8py", "fk92 w6k2", "3xr7"],
  ["whyline query impact", "e3mf", "", "", "n2qg", ""],
  ["whyline query roadmap", "gw3j", "v7k2", "d6aq 7hcx", "", ""],
  ["whyline test", "wfs3", "", "8nye", "ndrt", "tbfe"],
  ["whyline route", "pjre", "", "", "3aqd", ""],
  ["whyline init area", "4h3p", "", "", "", ""],
  ["domain / 状態遷移", "", "2htc 2sa6 3k90 3rch 43k0 47v0 4p1a 4tqd 5vp6 qw61", "", "0tke 1rkk 3qw6 awsp bjh4", ""],
  ["init workflow / adopt", "5y0y", "kdzf", "", "", ""],
  ["query structure / show", "qyk0", "", "", "629a e3r2", ""],
  ["review / guard", "8z88", "5vw6", "", "", "7ydd"],
  ["Hooks / CI / 規約", "tv22 8xgw bnem jczd p048 rym2", "avk3 a7jj dj2y 92ng abcq drdf dzt8 ezm9 gkbh gzfh j8mc kjyt ne7m nq55", "2vgv jv5k kg17", "amv5 vvf7 qprx fad6 gvn8", "x7kd cq0q 1e1p 92z5 9rsr bpjm qk5y qqvf"],
];

export const unassigned = "割り当てなし";
export const entries = [...table.map(([name]) => name), unassigned];
export const assignments = new Map<string, { entry: string; column: number }>();
for (const [entry, ...cells] of table) {
  for (const [column, cell] of cells.entries()) {
    for (const suffix of cell.split(" ").filter(Boolean)) {
      const id = "REQ-" + suffix;
      if (assignments.has(id)) throw new Error(id + " の割り当てが重複しています。");
      assignments.set(id, { entry, column });
    }
  }
}
