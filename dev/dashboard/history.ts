import { execFileSync } from "node:child_process";
import { existsSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import { tableFile } from "./assignments.ts";
import { localDate } from "./weeks.ts";

export type Counts = { counted: number; reqTotal: number };
type DailyCounts = Map<string, Counts>;
export type History = {
  date: string;
  past: { date: string; goals: DailyCounts | null }[];
  truncated: boolean;
};

// main の先頭から第 1 親だけをたどる。日本時間で同じ日のうち、最初に出会うのがその日の最後のコミット。
export function readHistory(head: string, count: (ledger: string[], paths: string[]) => DailyCounts,
    cwd = process.cwd()): History {
  const git = (...args: string[]) => execFileSync("git", args, {
    cwd, encoding: "utf8", timeout: 15_000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  });
  const commits = new Map<string, string>();
  let truncated = true;
  for (const line of git("log", "--first-parent", "--format=%H%x09%ct%x09%P%x09%s", head, "--").trimEnd().split("\n")) {
    const [id, time, parents, subject] = line.split("\t");
    const date = localDate(Number(time) * 1000);
    if (!commits.has(date)) commits.set(date, id);
    if (parents.includes(" ") && subject.startsWith("Merge pull request #85 ")) {
      truncated = false;
      break;
    }
  }
  const date = commits.keys().next().value!;
  // 古い形式の実装待ちを誤って数えない。最後の点にはページの分数をそのまま使う。
  if (truncated) return { date, past: [], truncated };
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-history-"));
  const past: History["past"] = [];
  for (const day of [...commits.keys()].sort()) {
    if (day >= date) continue;
    try {
      const id = commits.get(day)!;
      const blobs = new Map<string, string>();
      for (const entry of git("ls-tree", "-rz", id, "--", "ledger", "acceptance", "rules").split("\0")) {
        const match = /^100(?:644|755) blob ([0-9a-f]+)\t(.+)$/s.exec(entry);
        // 過去の割り当て表は Git から中身を取り出す前に除く。
        if (match && match[2] !== tableFile) blobs.set(match[2], match[1]);
      }
      // 過去のパスは展開しない。CUE だけを内容ごとに一度取り出し、検査にはファイル名だけを使う。
      const files = new Set(blobs.keys());
      const ledger = ledgerFiles("ledger", undefined, files).map(path => {
        const blob = blobs.get(path);
        if (!blob) throw new Error(`${path} がありません。`);
        const file = join(dir.path, blob + ".cue");
        if (!existsSync(file)) writeFileSync(file, git("cat-file", "blob", blob));
        return file;
      });
      past.push({ date: day, goals: count(ledger, [...files]) });
    } catch {
      // この日に限って欠測にし、前後の点をつながない。
      past.push({ date: day, goals: null });
    }
  }
  return { date, past, truncated };
}
