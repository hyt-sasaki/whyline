import { spawnSync } from "node:child_process";

const { status, stdout } = spawnSync(process.execPath, ["src/main.ts", "query", "roadmap"], {
  encoding: "utf8",
  timeout: 4000,
});

const additionalContext = status !== 0
  ? "whyline の残りの計画を取得できませんでした。ルートで `mise exec -- node src/main.ts query roadmap` を試してください。"
  : stdout
    ? `whyline の残りの計画（whyline query roadmap の出力。1 行に 1 件）:\n${stdout}`
    : "whyline の残りの計画はありません。";
console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
}));
