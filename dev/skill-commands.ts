import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

function checkFile(file: string, verbs: Set<string>, tasks: Set<string>): void {
  // marked has no source positions and folds newlines in code spans. Tag the
  // program names first so identical commands in prose cannot shift a report.
  const source = readFileSync(file, "utf8").replaceAll("\0", "\uFFFD").split(/\r\n?|\n/)
    .map((line, i) => line.replace(/(?<![\w.:-])(?:whyline|mise)(?=\s|$)/g, `$&\0${i + 1}`)).join("\n");
  void marked.walkTokens(marked.lexer(source), (token) => {
    if (token.type !== "code" && token.type !== "codespan") return;
    const command = /(?:whyline\0(\d+)|mise\0(\d+)[ \t]+run(?:[ \t]+--[^\s;&|]*)*)[ \t]+/g;
    for (const match of token.text.matchAll(command)) {
      const [, verbLine, taskLine] = match;
      const rest = token.text.slice(match.index + match[0].length);
      // Match a literal name with optional paired quotes, leaving placeholders such as <task> alone.
      const name = /^(["']?)([\p{L}\p{N}_][\p{L}\p{N}_:./+@-]*)\1/u.exec(rest)?.[2];
      if (!name || (verbLine ? verbs : tasks).has(name)) continue;
      console.error(`${file}:${verbLine ?? taskLine}: ${verbLine ? "whyline" : "mise run"} ${name} は存在しません`);
      process.exitCode = 1;
    }
  });
}

try {
  const [dir, ...extra] = process.argv.slice(2);
  if (!dir || extra.length) throw new Error("使い方: node dev/skill-commands.ts <スキルのフォルダ>");

  const usage = spawnSync(process.execPath, [join(import.meta.dirname, "../src/main.ts")], { encoding: "utf8" });
  if (usage.error) throw usage.error;
  const verbs = new Set([...usage.stderr.matchAll(/\bwhyline ([\w-]+)/g)].map((m) => m[1]));
  if (!verbs.size) throw new Error("whyline の使い方から動詞を取得できません。");

  const list = execFileSync("mise", ["tasks", "ls", "--json", "--hidden", "--no-global"], { encoding: "utf8" });
  const entries: { name: string; aliases: string[] }[] = JSON.parse(list);
  const tasks = new Set(entries.flatMap(({ name, aliases }) => [name, ...aliases]));

  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
      checkFile(join(entry.parentPath, entry.name), verbs, tasks);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
