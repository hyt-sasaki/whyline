import { globSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

type Package = { name: string; version: string; license?: string; optionalDependencies?: Record<string, string> };

/** node_modules に入れたパッケージのライセンス文を 1 つにまとめる。文の見つからないパッケージがあれば失敗する。 */
export function licenses(modules: string, extra: string): string {
  const packages = packageFolders(modules)
    .map((dir) => ({ ...JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Package, text: textIn(dir) }));
  const found = packages.map(({ name, version, license, text }) => ({
    title: `${name} ${version}（${license}）`,
    // OS ごとのファイルを分けたパッケージには文がない。それを読み込む元のパッケージの文を使う。
    text: text ?? packages.find((parent) => parent.text && parent.optionalDependencies?.[name])?.text
      ?? read(join(extra, name + ".txt")),
  }));
  const missing = found.filter(({ text }) => !text);
  if (missing.length) {
    throw new Error(`ライセンス文のないパッケージがあります：${missing.map(({ title }) => title).join("、")}。` +
      `元のリポジトリの文を ${extra}/<パッケージの名前>.txt に置いてください。`);
  }
  return found.map(({ title, text }) => `${title}\n\n${text?.trim()}\n`).join(`\n${"-".repeat(80)}\n\n`);
}

// パッケージの中にも package.json だけの下のフォルダーがあるので、node_modules の直下だけを数える。
function packageFolders(modules: string): string[] {
  return globSync(["*/package.json", "@*/*/package.json", "**/node_modules/{*,@*/*}/package.json"], { cwd: modules })
    .map((file) => join(modules, dirname(file))).sort();
}

function textIn(dir: string): string | undefined {
  const files = readdirSync(dir).filter((file) => /^(?:licen[cs]e|copying|notice)/i.test(file)).sort();
  return files.map((file) => read(join(dir, file))).filter(Boolean).join("\n") || undefined;
}

function read(file: string): string | undefined {
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, "utf8") : undefined;
}
