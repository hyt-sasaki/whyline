import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { git } from "../../modules/external/git.ts";

// 展開した配布ファイルだけで whyline が動くかを、環境ごとに確かめる（#633）。PATH に node、npm、cue、git が要る。
// 使い方：node dev/tasks/kit/bundle-smoke.ts <展開したフォルダー>/bin/whyline
const [file] = process.argv.slice(2);
if (!file) throw new Error("bin/whyline の場所を渡してください。");
const cli = resolve(file);
using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-smoke-"));
process.chdir(temp.path);

const write = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const commit = (message: string) => {
  git(".", "add", "-A");
  git(".", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", message);
};
const whyline = (args: string[], input = "", expected = 0) => {
  const { status, stdout, stderr, error } = spawnSync(cli, args, { encoding: "utf8", input });
  assert.equal(status, expected, `whyline ${args.join(" ")}: ${error?.message ?? ""}\n${stdout}${stderr}`);
  console.log(`通った：whyline ${args.join(" ")}`);
  return stdout;
};

git(".", "init", "-qb", "main");
write(".gitignore", "node_modules/\n");
whyline(["init"]);
write("ledger/project.cue", `package ledger
nodes: {
	"GOAL-0001": {kind: "Goal", title: "memo", status: "active", metric: "m", budget: "1h"}
	"GROUP-0002": {kind: "Group", title: "g", reqs: ["REQ-0003"]}
	"REQ-0003": {kind: "Req", goal: "GOAL-0001", verify: "test", statement: "s"}
	"DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["REQ-0003"]}
}
`);
const test = "acceptance/REQ-0003.memo.test.ts";
write(test, `import assert from "node:assert/strict";
import { test } from "node:test";
import { memo } from "../src/memo.ts";

test("memo", () => assert.equal(memo, 1));
`);
write("src/memo.ts", "export const memo = 1;\n");
write("package.json", '{ "private": true, "type": "module" }\n');
execFileSync("npm", ["install", "--save-dev", "--silent", "--no-audit", "--no-fund", "typescript", "@types/node@24"]);
commit("仕様");

whyline(["test"]);
git(".", "checkout", "-qb", "impl");
write("src/memo.ts", "export const memo = 1; // 変えた\n");
commit("実装");
// 受け入れテストの import を読むので、ネイティブのファイルが要る。
assert.match(whyline(["check"]), /"violations":0/);
const event = { cwd: process.cwd(), hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: resolve(test) } };
assert.match(whyline(["guard"], JSON.stringify(event)), /"deny"/, "実装のブランチでは、受け入れテストの編集を止める");

// 約束の文は、CLI のコードとは別のファイルとして配る。入れ忘れると、違反ではなく終了コード 2 になる。
write("apm.lock.yaml", "dependencies:\n  - repo_url: hyt-sasaki/whyline\n    version: 0.0.0\n");
write("AGENTS.md", "<!-- apm:start -->\n古い約束\n<!-- apm:end -->\n");
assert.match(whyline(["check"], "", 1), /"rule":"REQ-j0fd"/, "配っている約束の文と、AGENTS.md の文を比べる");
