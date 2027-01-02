// #856 の「PR 1 を出す前」の 1 を、CI の Linux と macOS で試す。main には入れない。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = mkdtempSync(join(tmpdir(), "explainer-trial-"));
const repo = join(base, "repo");
const cache = join(base, "cache");
const skills = [".claude/skills", ".agents/skills"].map(dir => join(dir, "whyline-explainer/scripts"));
mkdirSync(join(repo, "src"), { recursive: true });
for (const dir of skills) cpSync(join(import.meta.dirname, "scripts"), join(repo, dir), { recursive: true });
writeFileSync(join(repo, "src/main.ts"), 'import { a } from "./a.ts";\nimport { b } from "./missing.ts";\nconsole.log(a, b);\n');
writeFileSync(join(repo, "src/a.ts"), "export const a = 1;\n");
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repo, encoding: "utf8" });
git("init", "-q");
git("add", "-A");
git("commit", "-qm", "init");

function run(dir: string, env: NodeJS.ProcessEnv) {
  const start = Date.now();
  const result = spawnSync(process.execPath, [join(dir, "explainer.ts")], {
    cwd: repo, encoding: "utf8", env: { ...process.env, XDG_CACHE_HOME: cache, ...env },
  });
  console.log(`${dir}: 終了コード ${result.status}、${Date.now() - start} ms\n${result.stderr}${result.stdout}`);
  return result.status;
}
assert.equal(run(skills[0], {}), 0);
// 2 回目は、つながらない registry を指しても動けば、npm に通信していない。
const offline = { npm_config_registry: "http://127.0.0.1:9", npm_config_offline: "true" };
assert.equal(run(skills[1], offline), 0);
// 部品がなく、取れもしないときは、評価できないで止まる。
assert.equal(run(skills[0], { ...offline, npm_config_cache: join(base, "npm"), XDG_CACHE_HOME: join(base, "other") }), 2);
assert.equal(readdirSync(join(cache, "whyline-explainer")).length, 1);
assert.deepEqual(readdirSync(join(base, "other/whyline-explainer")), []);
assert.equal(git("status", "--porcelain", "--ignored"), "");
console.log("作業ツリーは変わっていません");
