const { spawnSync } = require("node:child_process");

// Installed projects use the default. The repository can pass node src/main.ts.
const [command = "./node_modules/.bin/whyline", ...args] = process.argv.slice(2);
const { status, stdout, stderr } = spawnSync(command, [...args, "query", "roadmap"], {
  encoding: "utf8",
  timeout: 4000,
  env: { ...process.env, NODE_NO_WARNINGS: "1" }, // Older Node.js versions would mix their own warnings into the explanation.
});

if (status !== 0) process.exit(1); // The hook command prints the failure message, as it does without Node.js.
const additionalContext = `whyline query roadmap の出力:\n${stderr}${stdout}`;
console.log(JSON.stringify({
  hookSpecificOutput: { hookEventName: "SessionStart", additionalContext },
}));
