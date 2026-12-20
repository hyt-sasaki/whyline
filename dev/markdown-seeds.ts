import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseSeed } from "./idea-seeds.ts";

try {
  const [dir, ...extra] = process.argv.slice(2);
  if (!dir || extra.length) throw new Error("使い方: node dev/markdown-seeds.ts <Markdown のフォルダ>");
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".md")).sort((a, b) => a.name.localeCompare(b.name));
  const seeds = entries.map(({ name }, index) => {
    try {
      const text = readFileSync(join(dir, name), "utf8");
      const yaml = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text)?.[1];
      if (!yaml) throw new Error("先頭に --- で囲んだ YAML プロパティを置いてください。");
      let json: string;
      try {
        json = execFileSync("cue", ["export", "yaml:", "-", "--out", "json"], {
          input: yaml, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 10_000,
        });
      } catch { throw new Error("先頭の YAML プロパティの書式を直してください。"); }
      return parseSeed(JSON.parse(json));
    } catch (error) {
      // Never echo a filename or a note body to a scheduled run log.
      throw new Error(`Markdown アダプタの ${index + 1} 件目（ファイル名順）の先頭: ${(error as Error).message}`);
    }
  });
  for (const seed of seeds) console.log(JSON.stringify(seed));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
