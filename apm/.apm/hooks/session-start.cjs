const { spawnSync } = require("node:child_process");

// Installed projects use the default. The repository can pass node src/main.ts.
const [command = "./node_modules/.bin/whyline", ...args] = process.argv.slice(2);
const { status, stdout } = spawnSync(command, [...args, "query", "roadmap"], {
  encoding: "utf8",
  timeout: 4000,
});

if (status !== 0) process.exit(1); // The hook command prints the failure message, as it does without Node.js.
const additionalContext = stdout
  ? `完了にできる GOAL、始められる GOAL、見直し条件のある決定（whyline query roadmap の出力。1 行に 1 件。進行中の GOAL と実装待ちの要件は出ません）:\n${stdout}`
  : "完了にできる GOAL、始められる GOAL、見直し条件のある決定はありません。進行中の GOAL と実装待ちの要件は、この一覧に出ません。定義ファイル（ledger/）で確認してください。";
console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
}));
