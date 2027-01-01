export function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// エスケープ後の入力にはない <番号> にコードを退避し、その中の記号には触れない。
// 題名自体が Issue や PR へのリンクなので、文中のリンクは表示名だけを残す。
export function inline(text: string) {
  const code: string[] = [];
  return escape(text)
    .replace(/(`{1,2})([^\n]+?)\1/g, (_, _ticks, value: string) => `<${code.push(value) - 1}>`)
    .replace(/\[([^[\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/(\*{1,3})(?!\s)([^*\n]+)(?<!\s)\1/g, "$2")
    .replace(/(?<!\w)(_{1,3})(?!\s)([^_\n]+)(?<!\s)\1(?!\w)/g, "$2")
    .replace(/<(\d+)>/g, (_, index: string) => `<code>${code[Number(index)]}</code>`);
}
