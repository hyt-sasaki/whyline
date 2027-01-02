import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { sizeLimits } from "../../modules/external/source-lines.ts";
import { dailyCommits } from "./history.ts";
import { limitChart, margin } from "./limit-chart.ts";
import { limitTrends, type LimitPoint } from "./limits.ts";

const count = (text: string, part: string) => text.split(part).length - 1;
const chart = (points: LimitPoint[]) => limitChart({ name: "例", points });

test("各日の最後のコミットで、値はいまの数え方、上限はその日のテストから読み、読めないものだけを欠測にする", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-limits-"));
  const git = (date: string, ...args: string[]) => execFileSync("git", args, { cwd: dir.path, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: "test", GIT_COMMITTER_NAME: "test",
      GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_EMAIL: "t@example.invalid" } }).trim();
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(dir.path, path)), { recursive: true });
    writeFileSync(join(dir.path, path), body);
  };
  const commit = (day: string) => {
    const date = `2026-12-${day}T03:00:00Z`;
    git(date, "add", "-A");
    git(date, "commit", "-qm", "変更");
  };
  const old = "acceptance/REQ-tbfe.size-limits.test.ts";
  git("", "init", "-q");
  write("AGENTS.md", "a\nb\n");
  write("src/main.ts", "// 説明\n\nvoid 0;\n");
  commit("18");
  write(old, "const L1_LIMIT = 300;\nconst AGENTS_LIMIT = 60;\n");
  commit("19");
  rmSync(join(dir.path, old));
  write("acceptance/SPEC-tbfe.size-limits.test.ts", "const L1_LIMIT = 200;\nconst AGENTS_LIMIT = 2 * 30;\n");
  commit("20");
  write("acceptance/SPEC-tbfe.size-limits.test.ts", "const L1_LIMIT = 200;\n");
  write("src/main.ts", "void (;\n");
  commit("21");
  write("src/main.ts", "void 0;\nvoid 1;\n");
  commit("22");
  const [agents, l1] = limitTrends(dailyCommits("HEAD", dir.path).days, dir.path);
  assert.deepEqual(agents.points, [
    { date: "2026-12-18", value: 2, limit: undefined }, { date: "2026-12-19", value: 2, limit: 60 },
    { date: "2026-12-20", value: 2, limit: null }, { date: "2026-12-21", value: 2, limit: undefined },
    { date: "2026-12-22", value: 2, limit: undefined },
  ]);
  assert.deepEqual(l1.points, [
    { date: "2026-12-18", value: 1, limit: undefined }, { date: "2026-12-19", value: 1, limit: 300 },
    { date: "2026-12-20", value: 1, limit: null }, { date: "2026-12-21", value: null, limit: 200 },
    { date: "2026-12-22", value: 2, limit: 200 },
  ]);
});

test("上限は変わった日に段になり、上限がまだない日と読めない日には線を引かない", () => {
  const days: LimitPoint[] = [
    { date: "2026-12-18", value: 50 }, { date: "2026-12-19", value: 50, limit: 100 }, { date: "2026-12-20", value: 50, limit: 200 },
    { date: "2026-12-21", value: null, limit: 200 }, { date: "2026-12-22", value: 60, limit: null }, { date: "2026-12-23", value: 60, limit: 200 },
  ];
  const svg = chart(days);
  // 縦軸は 0 から 200。12/20 に、上限が 100 から 200 へ縦に上がる。
  const [step, flat, ...more] = [...svg.matchAll(/class="limit" points="([^"]+)"/g)].map(m => m[1].split(" ").map(p => Number(p.split(",")[1])));
  assert.deepEqual([step, flat, more], [[66, 66, 16], [16, 16, 16], []]);
  assert.equal(count(svg, '<polyline class="counted"'), 3);
  assert.equal(count(svg, "<polygon"), 1);
  assert.equal(count(svg, "<circle"), 5);
  assert.match(svg, /2 日分を読めませんでした/);
  assert.match(svg, /60 行<\/b>　上限 200 行　余裕 140 行/);
  assert.doesNotMatch(chart(days.slice(0, 3)), /読めませんでした/);
});

test("上限の行をページが読めなければ、読める形をエラー文に出す", () => {
  const file = "acceptance/SPEC-tbfe.size-limits.test.ts";
  for (const text of ["export const L1_LIMIT = 300;", "const L1_LIMIT = 300;\nconst L1_LIMIT = 300;"]) {
    assert.throws(() => sizeLimits([file], () => text), /L1_LIMIT を読めません[^]*const L1_LIMIT = 300;/);
  }
  assert.throws(() => sizeLimits([file, file.replace("SPEC", "REQ")], () => ""), /2 つ以上/);
});

test("余裕が 0 なら赤くし、上限を超えたら超過と書いて帯を付けない。読めない最新の日は 0 と見せない", () => {
  const at = (value: number | null, limit?: number | null) =>
    margin({ name: "例", points: [{ date: "2026-12-18", value, limit }] });
  assert.equal(at(59, 60), "余裕 1 行");
  assert.match(at(60, 60), /class="bad">余裕 0 行/);
  assert.match(at(66, 60), /class="bad">超過 6 行/);
  assert.equal(at(66), "上限なし");
  for (const unread of [at(null, 60), at(60, null)]) assert.match(unread, /class="bad">読めませんでした/);
  const points = [50, 66, 66].map((value, i) => ({ date: `2026-12-${18 + i}`, value, limit: 60 }));
  assert.equal(count(chart(points), "<polygon"), 0);
  assert.equal(count(chart([points[0], { ...points[0], date: "2026-12-19" }]), "<polygon"), 1);
  for (const only of [chart([points[0]]), chart([{ date: "2026-12-18", value: null, limit: null }])]) assert.doesNotMatch(only, /NaN|Infinity|<polyline/);
});
