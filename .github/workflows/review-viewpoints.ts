// 週次点検と相互レビューで同じ行を数える。権限を持つ job で PR のファイルを
// 読み込まないよう、次の関数は cross-review.yml にも置き、テストで一致を確かめる。
export function viewId(path = "", mode = "") {
  if (mode !== "100644" && mode !== "100755") return;
  return /^\.apm\/skills\/design-viewpoints\/viewpoints\/(VIEW-[0-9a-hjkmnp-tv-z]{4})\.[^./][^/]*\.md$/.exec(path)?.[1];
}

export function reviewFields(body = "") {
  const missing = new Set(["## 観点ごと", "## 観点の外"]);
  const items = [];
  const lines = body.split(/\r?\n/);
  let heading = "", fence = "", comment = false;
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
      continue;
    }
    if (comment || line.trimStart().startsWith("<!--")) {
      comment = !line.includes("-->");
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (/^#{1,2} /.test(line)) {
      heading = line.trimEnd();
      continue;
    }
    if (line.trim()) missing.delete(heading);
    if (!line.startsWith("- 要修正:")) continue;
    let view, prevention, kind;
    for (let i = index + 1; i < lines.length; i++) {
      const field = /^(?:  )?(観点|防ぎ方|種類):([\s\S]*)$/.exec(lines[i]);
      if (!field) break;
      const value = field[2].trim();
      if (field[1] === "観点") view = view === undefined ? value : "";
      if (field[1] === "防ぎ方") prevention = prevention === undefined ? value : "";
      if (field[1] === "種類") kind = kind === undefined ? value : "";
    }
    items.push({ line: index + 1, view, prevention, kind });
  }
  return { missing, items };
}

export function isCheckProposal(prevention = "") {
  return /^検査にする（(?:Issue )?#[1-9]\d*）$/.test(prevention);
}
