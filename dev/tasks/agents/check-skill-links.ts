import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join } from "node:path";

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
  console.log(`配るスキルの相対リンクから SKILL.md を ${read} 件読みました。`);
} catch (error) {
  console.error("スキルのリンクを検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
