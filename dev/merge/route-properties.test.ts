// 例に書いていない組み合わせで、PR の読み方が軽くなるのを見つける（DEC-p6sd、SPEC-pjre）。
// 分類と読み方の行の組み合わせを、フォルダーを 1 つずつ使って全部作り、1 つのリポジトリにまとめて判定する。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { reviewChanges } from "../../src/kernel/changes.ts";
import { type ReadMode, readModes } from "../../src/kernel/paths.ts";
import { gitOutput } from "../external/git.ts";

type Row = ReadMode | undefined;
const rows: Row[] = [undefined, ...readModes];
const weight = (row: Row) => readModes.indexOf(row ?? "diff");

// 外のフォルダーと中のフォルダーの行を、変える前と後で、ない場合も含めて全部組み合わせる。
const nested = rows.flatMap((outer) => rows.flatMap((inner) => rows.flatMap((newOuter) => rows.map((newInner) =>
  ({ side: "free", called: false, outer, inner, newOuter, newInner })))));
// 検査が動かすファイルは検査側に加わるので、外のフォルダーの行だけで、分類ごとに組み合わせる。
const checked = ["check", "impl"].flatMap((side) => rows.flatMap((outer) => rows.map((newOuter) =>
  ({ side, called: true, outer, inner: undefined, newOuter, newInner: undefined }))));
const cases = [...nested, ...checked].map((one, i) => ({ ...one, folder: `f${i}/` }));
type Case = typeof cases[number];

const files = ({ folder }: Case) => [`${folder}a.ts`, `${folder}in/b.ts`] as const;
const table = (readsOf: (one: Case) => [Row, Row]) => {
  const reads = cases.flatMap((one) => readsOf(one).flatMap((row, i) => row ? [[one.folder + ["", "in/"][i], row]] : []));
  return `package ledger\npaths: ${JSON.stringify({ "ledger/": "contract", ...Object.fromEntries(cases.map(({ folder, side }) => [folder, side])) })}\n` +
    `reads: ${JSON.stringify(Object.fromEntries(reads))}\n`;
};

test("PR が行をどう変えても、読み方は変える前と後の重いほうより軽くならず、ファイルを足しても軽くならない", (t) => {
  const original = process.cwd();
  const cwd = mkdtempSync(join(tmpdir(), "whyline-route-properties-"));
  t.after(() => {
    process.chdir(original);
    rmSync(cwd, { recursive: true, force: true });
  });
  process.chdir(cwd);
  const commit = (changes: Record<string, string>) => {
    for (const [path, text] of Object.entries(changes)) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    gitOutput(["add", "-A"]);
    gitOutput(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "x"]);
    return gitOutput(["rev-parse", "HEAD"]).trim();
  };
  const all = (text: string, name = (path: string) => path) => Object.fromEntries(cases.flatMap(files).map((path) => [name(path), text]));
  const modes = (base: string) => new Map(reviewChanges(base)!.paths.map(({ path, mode }) => [path, weight(mode)]));

  gitOutput(["init", "-q", "-b", "main"]);
  const base = commit({ ...all("\n"), "ledger/paths.cue": table(({ outer, inner }) => [outer, inner]) });
  commit({ ...all("// changed\n"), "ledger/paths.cue": table(({ newOuter, newInner }) => [newOuter, newInner]),
    "mise.toml": `[tasks.check]\nrun = ${JSON.stringify(cases.filter(({ called }) => called).map((one) => `node ${files(one).join(" && node ")}`))}\n` });
  const before = modes(base);
  commit({ ...all("\n", (path) => path.replace(".ts", ".new.ts")), "README.md": "\n" });
  const after = modes(base);

  for (const one of cases) {
    const [outside, inside] = files(one);
    const expected = { [outside]: [one.outer, one.newOuter], [inside]: [one.inner ?? one.outer, one.newInner ?? one.newOuter] };
    for (const [path, both] of Object.entries(expected)) {
      // 検査側に加わったファイルは、ずれだけを見る場所にあっても、差分を読む。
      const heaviest = Math.max(...both.map((row) => weight(row === "drift" && one.called && one.side === "check" ? "diff" : row)));
      assert.equal(before.get(path), heaviest, JSON.stringify({ ...one, path }));
      assert.ok(after.get(path)! >= heaviest, JSON.stringify({ ...one, path, added: true }));
    }
  }
});
