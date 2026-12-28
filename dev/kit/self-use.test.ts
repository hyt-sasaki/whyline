import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, matchesGlob, sep } from "node:path";
import { test } from "node:test";
import { matchesPrefix } from "../../src/kernel/paths.ts";
import { localOnly, shipped, viewpoints, type Row } from "./self-use.ts";

const table = "dev/kit/self-use.ts";

function filesUnder(dir: string) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => join(entry.parentPath, entry.name).split(sep).join("/")).sort();
}

function distribution() {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json"], {
    encoding: "utf8", stdio: "pipe", timeout: 60_000,
  });
  const [pack]: { files: { path: string }[] }[] = JSON.parse(output);
  const npm = pack.files.map(file => file.path);
  const apm = filesUnder("apm/.apm");
  return { npm, apm };
}

function references() {
  const errors: string[] = [];
  for (const { prefix, use } of shipped) {
    for (const { file, name } of use ?? []) {
      const exists = statSync(file, { throwIfNoEntry: false })?.isFile();
      if (exists && name.trim() && readFileSync(file, "utf8").includes(name)) continue;
      const problem = exists ? `${file} に「${name}」がありません` : `${file} がありません`;
      errors.push(`${problem}。${file} に「${name}」の参照を戻すか、${table} の ${prefix} の use を直してください。` +
        "使うのをやめたら use を reason に替え、理由を書いてください。");
    }
  }
  return errors;
}

function compare(files: string[], rows: Row[], section: "shipped" | "localOnly") {
  const errors: string[] = [];
  const used = new Set<Row>();
  const where = `${table} の ${section}`;
  for (const file of files) {
    const row = rows.find(({ prefix, files: pattern }) => matchesPrefix(file, prefix) &&
      (!pattern || matchesGlob(file.slice(prefix.length), pattern)));
    if (row) used.add(row);
    else if (section === "shipped") {
      errors.push(`${file} の使い方が未登録です。${where} に { prefix: "${file}", reason: "使わない理由" } を追加してください。` +
        '使う場合は reason を use: [{ file: "使うファイル", name: "その中の参照名" }] に替えてください。理由がなければ配布をやめることも検討してください。');
    } else {
      errors.push(`${file} を配っていません。配布対象に加えるか、${where} に { prefix: "${file}", reason: "配らない理由" } を追加してください。`);
    }
  }
  for (const row of rows) {
    if (!used.has(row)) errors.push(`${where} の ${row.prefix} に当たるファイルがありません。パスを直すか、この行を削除してください。`);
    if (!row.use && !row.reason.trim()) errors.push(`${where} の ${row.prefix} の reason に理由を書いてください。`);
  }
  return errors;
}

// #402・#403 mise run check のたびに、その時点の npm pack と apm/.apm/ の中身を調べる。
// 手元と CI で条件は同じで、結果は機械によらない。PR の CI は check:ci だけを実行するため、このテストは動かない。
// 理由のない違いが 1 件でもあれば失敗。自分でも使うか、使わない理由を 1 行書く。
// 理由がなければ配布をやめることも検討する。配布物をそのまま使い、差が生じなくなったらこの検査をやめる。
test("配布物を使う場所か使わない理由と、ソースを配らない理由が揃っている", t => {
  // tsconfig.json の参照を消すと prepack も失敗する。先に参照の直し方を出す。
  const broken = references();
  if (broken.length) assert.fail(broken.join("\n"));
  const { npm, apm } = distribution();
  const sources = new Set(npm.map(file => file.replace(/^dist\/(.+)\.js$/, "src/$1.ts")));
  const src = filesUnder("src");
  const missing = src.filter(file => !sources.has(file));
  const views = filesUnder(viewpoints).filter(path => !apm.includes("apm/" + path));
  const errors = [
    ...compare([...npm, ...apm], shipped, "shipped"),
    ...compare([...missing, ...views], localOnly, "localOnly"),
  ];
  if (errors.length) assert.fail(errors.join("\n"));
  t.diagnostic(`npm ${npm.length} 件、APM ${apm.length} 件、src/ ${src.length} 件のうち未配布 ${missing.length} 件。理由のない違い 0 件。`);
});
