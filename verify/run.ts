// Run `whyline check` on each scene in scenes.json and print rows for the PR template's table.
// Exits 1 if any scene's exit code differs from the expected one.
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
  const dir = mkdtempSync(join(tmpdir(), "whyline-verify-"));
  try {
    cpSync(join(kit, "fixtures", "verify", s.fixture), dir, { recursive: true });
    if (s.git) {
      for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=v", "-c", "user.email=v@example.invalid", "commit", "-q", "-m", "init"]]) {
        if (run("git", args, dir).status !== 0) throw new Error(`git ${args[0]} failed`);
      }
    }
    const r = run(process.execPath, [join(kit, "src", "main.ts"), "check"], dir);
    const lines = r.stdout.split("\n").filter((l) => l.trim() !== "");
    const rules = lines.slice(0, -1).map((l) => (JSON.parse(l) as { rule: string }).rule);
    const said = r.status === 2 ? r.stderr.split("\n").find((l) => l.trim() !== "" && !l.includes("SecurityWarning") && !l.includes("--trace-warnings")) ?? "" : rules.length ? `違反 ${rules.length} 件（${rules.join("、")}）` : "違反なし";
    const ok = r.status === s.exit;
    if (!ok) failed = true;
    const how = `\`mise run verify\`：fixtures/verify/${s.fixture} を${s.git ? " git のリポジトリ" : " git でないディレクトリ"}に置いて \`whyline check\`（期待する終了コード ${s.exit}）`;
    return `| ${cell(s.condition)} | ${cell(how)} | ${cell(`終了コード ${r.status}。${said}`)} | ${ok ? "通った" : "通らなかった"} |`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const head = run("git", ["rev-parse", "--short", "HEAD"], kit).stdout.trim();
const dirty = run("git", ["status", "--porcelain"], kit).stdout.trim() !== "";
console.log(["| 終わりの条件 | どう動かしたか | 実際の出力 | 結果 |", "| --- | --- | --- | --- |", ...rows, "", `動かした commit：${head}${dirty ? "（コミットしていない変更あり）" : ""}`].join("\n"));
process.exitCode = failed ? 1 : 0;
