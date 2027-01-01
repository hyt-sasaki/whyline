import { existsSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ledgerFiles } from "../../src/kernel/ledger-files.ts";
import { gitOutput } from "../external/git.ts";
import { tableFile } from "./assignments.ts";
import { localDate } from "./weeks.ts";

export type Counts = { counted: number; reqTotal: number };
type DailyCounts = Map<string, Counts>;
export type History = {
  date: string;
  past: { date: string; goals: DailyCounts | null }[];
  truncated: boolean;
};

export type DailyCommits = { days: { date: string; id: string }[]; truncated: boolean };

const gitAt = (cwd: string) => (...args: string[]) => gitOutput(args, {
  cwd, timeout: 15_000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
});

// main の先頭から第 1 親だけをたどる。日本時間で同じ日のうち、最初に出会うのがその日の最後のコミット。古い日から並べる。
export function dailyCommits(head: string, cwd = process.cwd()): DailyCommits {
  const commits = new Map<string, string>();
  let truncated = true;
  for (const line of gitAt(cwd)("log", "--first-parent", "--format=%H%x09%ct%x09%P%x09%s", head, "--").trimEnd().split("\n")) {
    const [id, time, parents, subject] = line.split("\t");
    const date = localDate(Number(time) * 1000);
    if (!commits.has(date)) commits.set(date, id);
    if (parents.includes(" ") && subject.startsWith("Merge pull request #85 ")) {
      truncated = false;
      break;
    }
  }
  // 時計のずれで先頭のコミットより新しい日付になった日は使わない。
  const latest = commits.keys().next().value!;
  const days = [...commits].map(([date, id]) => ({ date, id })).filter(({ date }) => date <= latest);
  return { days: days.sort((a, b) => a.date < b.date ? -1 : 1), truncated };
}

// 最新の日は、ページの分数を使うので数えない。
export function readHistory({ days, truncated }: DailyCommits, count: (ledger: string[], paths: string[]) => DailyCounts,
    cwd = process.cwd()): History {
  const git = gitAt(cwd);
  const { date } = days.at(-1)!;
  // 古い形式の実装待ちを誤って数えない。最後の点にはページの分数をそのまま使う。
  if (truncated) return { date, past: [], truncated };
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-history-"));
  const past: History["past"] = [];
  for (const { date: day, id } of days.slice(0, -1)) {
    try {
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
