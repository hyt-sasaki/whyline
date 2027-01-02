import { accessSync, constants, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { readCue } from "../../modules/external/cue.ts";

const source = "dev/tasks/agents/hooks.cue";
// CUE から片方を消しても、照合するファイルは減らさない。
const files = { claude: ".claude/settings.json", codex: ".codex/hooks.json" };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSettings(file: string) {
  const text = readFileSync(file, "utf8");
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    throw new Error(`${file} を JSON として読めません。ファイルの内容を確認してください。`);
  }
  if (!isObject(settings)) throw new Error(`${file} に JSON オブジェクトを指定してください。`);
  return settings;
}

try {
  const { values: { check } } = parseArgs({ options: { check: { type: "boolean" } } });
  const generated = readCue([source, "src/kernel/permissions.json"]);
  if (!isObject(generated)) throw new Error(`${source} の内容を読み取れません。`);
  // 両方の出力と設定を確認してから書く。設定を CUE に渡すと、欠けた値が補われてしまう。
  const changes = Object.entries(files).flatMap(([agent, file]) => {
    const hooks = generated[agent];
    if (!isObject(hooks)) throw new Error(`${source} に ${agent} 用の hooks を定義してください。`);
    const settings = readSettings(file);
    if (isDeepStrictEqual(settings.hooks, hooks)) return [];
    return [{ file, text: JSON.stringify({ ...settings, hooks }, null, 2) + "\n" }];
  });

  if (check) {
    for (const { file } of changes) {
      console.error(`${file} の hooks が ${source} と異なります。`);
    }
    if (changes.length) {
      console.error(`${source} を直し、mise run hooks:write を実行してください。`);
      process.exitCode = 1;
    }
  } else {
    for (const { file } of changes) accessSync(file, constants.W_OK);
    for (const { file, text } of changes) writeFileSync(file, text);
  }
} catch (error) {
  console.error("フックの設定を処理できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
