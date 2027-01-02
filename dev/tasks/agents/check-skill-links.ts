import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";

const shared = new Set(["whyline-upstream", "whyline-change", "whyline-inconsistency"]);

function problem(link: string, name: string): string | undefined {
  const expected = shared.has(name) ? `../../apm/.apm/skills/${name}` : undefined;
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

try {
  let read = 0;
  for (const dir of [".claude/skills", ".agents/skills"]) {
    // checkout でリンクが通常ファイルに変わった場合や、リンク自体がない場合も確かめる。
    for (const name of new Set([...shared, ...readdirSync(dir)])) {
      const error = problem(join(dir, name), name);
      if (error) {
        console.error(error);
        process.exitCode = 1;
      } else if (shared.has(name)) read++;
    }
  }
  if (process.exitCode) {
    console.error("配るスキルの改名は、次の順に 3 つの PR に分けてください。\n" +
      "1. 検査側で両方のリンクを外し、dev/tasks/agents/check-skill-links.ts の shared から旧名を外す。\n" +
      "2. 実装側で apm/.apm/skills/ のスキルの名前を変える。\n" +
      "3. 検査側で両方に新しいリンクを置き、shared に新名を加える。");
  }
  console.log(`配るスキルの相対リンクから SKILL.md を ${read} 件読みました。`);
} catch (error) {
  console.error("スキルのリンクを検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
