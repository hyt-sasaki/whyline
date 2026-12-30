const { spawnSync } = require("node:child_process");

const { status, stdout } = spawnSync("./node_modules/.bin/whyline", ["query", "roadmap"], {
  encoding: "utf8",
  timeout: 4000,
});

if (status !== 0) process.exit(1); // The hook command prints the failure message, as it does without Node.js.
const additionalContext = stdout
  ? `whyline の残りの計画（whyline query roadmap の出力。1 行に 1 件）:\n${stdout}`
  : "whyline の残りの計画はありません。";
console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
}));
