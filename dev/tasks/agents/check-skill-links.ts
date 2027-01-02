import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { readCue } from "../../modules/external/cue.ts";
import { gitOutput } from "../../modules/external/git.ts";

// 配るスキルの名前はすべて whyline- で始まる。リンク自体がない誤りは、dev/kit-tests/self-use.test.ts が見つける。
const isShared = (name: string) => name.startsWith("whyline-");

function problem(link: string, name: string): string | undefined {
  const expected = isShared(name) ? `../../apm/.apm/skills/${name}` : undefined;
  if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) {
    if (expected) return `${link} に ${expected} への相対リンクを置いてください。`;
    return;
  }

  const target = readlinkSync(link);
  const where = `${link} → ${target}`;
  if (!existsSync(link)) {
    const fix = target === expected ? "配布元のフォルダーを元に戻してください。"
      : `${expected ?? "正しい場所"} にリンクを張り直してください。`;
    return `${where} のリンク先がありません。${fix}`;
  }
  if (!expected) return;
  if (target !== expected) return `${where} を ${expected} への相対リンクに直してください。`;
  const file = join(link, "SKILL.md");
  try {
    if (statSync(file).isFile() && readFileSync(file, "utf8").trim()) return;
  } catch {
    // リンク先のフォルダーが残っていても、本文を読めないことがある。
  }
  return `${where} の SKILL.md を読めません。配布元の SKILL.md に本文があるか確認してください。`;
}

// 書き換えたファイルと消したファイルは `apm audit --ci` が止めるが、足したファイルは通す。
// 手元にだけある .DS_Store や __pycache__ で止めないよう、Git に入れたファイルだけを見る。
function extraFiles(): string[] {
  const files = "[for d in dependencies for f in d.deployed_files {f}, for f in *local_deployed_files | [] {f}]";
  const deployed = new Set(readCue(["apm.lock.yaml", "-e", files]) as string[]);
  return gitOutput(["ls-files", "-z", "--", ".claude", ".agents"]).split("\0").filter(path => path &&
    !deployed.has(path) &&
    path !== ".claude/settings.json" && // check:hooks が見る
    !/^\.(?:claude|agents)\/skills\/whyline-[^/]+$/.test(path)); // 配るスキルへのリンク。problem が見る
}

try {
  let read = 0;
  for (const dir of [".claude/skills", ".agents/skills"]) {
    for (const name of readdirSync(dir)) {
      const error = problem(join(dir, name), name);
      if (error) {
        console.error(error);
        process.exitCode = 1;
      } else if (isShared(name)) read++;
    }
  }
  if (process.exitCode) {
    console.error("配るスキルの改名は、次の順に 5 つの PR に分けてください。\n" +
      "1. 実装側で dev/kit-tests/self-use.ts の use を、使わない理由（reason）に替える。\n" +
      "2. 検査側で両方のリンクを外す。\n" +
      "3. 実装側で apm/.apm/skills/ のスキルの名前と、self-use.ts に書いた名前を変える。\n" +
      "4. 検査側で両方に新しいリンクを置く。\n" +
      "5. 実装側で self-use.ts を use に戻す。");
  }
  for (const path of extraFiles()) {
    console.error(`${path} は apm.lock.yaml にありません。.claude/ と .agents/ には直接置かず、このリポジトリのスキルは .apm/skills/ に、` +
      "外のスキルは apm.yml に書いて、mise exec -- apm install を実行してください。");
    process.exitCode = 1;
  }
  console.log(`配るスキルの相対リンクから SKILL.md を ${read} 件読みました。`);
} catch (error) {
  console.error("スキルの配置先を検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
