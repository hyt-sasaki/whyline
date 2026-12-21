import { spawnSync } from "node:child_process";

const { status, stdout } = spawnSync(process.execPath, ["src/main.ts", "query", "roadmap"], {
  encoding: "utf8",
});

// A one-line roadmap is itself valid JSON. Keep it separate from the hook response.
if (status === 0 && stdout) {
  console.log(JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: stdout },
  }));
}
