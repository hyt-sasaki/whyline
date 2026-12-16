// Run `whyline check` on each scene in scenes.json and print rows for the PR template's table.
// Exits 1 if any scene cannot run or returns an unexpected exit code.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Scene = { condition: string; fixture: string; git: boolean; exit: number };

const kit = join(import.meta.dirname, "..");
const scenes = JSON.parse(readFileSync(join(import.meta.dirname, "scenes.json"), "utf8")) as Scene[];
const run = (cmd: string, args: string[], cwd: string) => spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: 60_000 });
const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");

let failed = false;
const rows = scenes.map((s) => {
  const how = `\`mise run verify\`：fixtures/verify/${s.fixture} を${s.git ? " git のリポジトリ" : " git でないディレクトリ"}に置いて \`whyline check\`（期待する終了コード ${s.exit}）`;
  const row = (said: string, ok: boolean) => {
    if (!ok) failed = true;
    return `| ${cell(s.condition)} | ${cell(how)} | ${cell(said)} | ${ok ? "通った" : "通らなかった"} |`;
  };
  try {
    const dir = mkdtempSync(join(tmpdir(), "whyline-verify-"));
    try {
      cpSync(join(kit, "fixtures", "verify", s.fixture), dir, { recursive: true });
      if (s.git) {
        for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=v", "-c", "user.email=v@example.invalid", "commit", "-q", "-m", "init"]]) {
          if (run("git", args, dir).status !== 0) throw new Error(`git ${args[0]} failed`);
        }
      }
      const r = run(process.execPath, [join(kit, "src", "main.ts"), "check"], dir);
      if (r.error) throw r.error;
      const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
      const rules = lines.slice(0, -1).map((l) => (JSON.parse(l) as { rule: string }).rule);
      const said = r.status === 2 ? r.stderr.split("\n").find((l) => l.trim() !== "" && !l.includes("SecurityWarning") && !l.includes("--trace-warnings")) ?? "" : rules.length ? `違反 ${rules.length} 件（${rules.join("、")}）` : "違反なし";
      return row(`終了コード ${r.status}。${said}`, r.status === s.exit);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch (error) {
    return row(`実行エラー：${error instanceof Error ? error.message : String(error)}`, false);
  }
});

const revision = run("git", ["rev-parse", "--short", "HEAD"], kit);
const head = revision.status === 0 ? revision.stdout.trim() : "取得できませんでした";
const status = run("git", ["status", "--porcelain"], kit);
const dirty = status.status === 0 && status.stdout.trim() !== "";
console.log(["| 終わりの条件 | どう動かしたか | 実際の出力 | 結果 |", "| --- | --- | --- | --- |", ...rows, "", `動かした commit：${head}${dirty ? "（コミットしていない変更あり）" : ""}`].join("\n"));
process.exitCode = failed ? 1 : 0;
