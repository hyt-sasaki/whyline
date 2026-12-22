import { spawnSync } from "node:child_process";

const { status, stdout } = spawnSync(process.execPath, ["src/main.ts", "query", "roadmap"], {
  encoding: "utf8",
});

if (status === 0 && stdout) {
  const additionalContext = `whyline の残りの計画（whyline query roadmap の出力。1 行に 1 件）:\n${stdout}`;
  console.log(JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
  }));
}
