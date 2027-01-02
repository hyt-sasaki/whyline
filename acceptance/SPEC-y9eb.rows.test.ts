// SPEC-y9eb：ledger/paths.cue の分類は検査側だが、新しい場所の行を足すことと、なくなった場所の行を消すことだけは、
// 実装と一緒に入れてよい。ほかの書き換えは、いままでどおり SPEC-2cmn の違反になる。
// 防ぐ失敗：実装のついでに分類を書き換えて、すでにある検査を軽くする。
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { assertClean, violations } from "../test-support/run.ts";
import type { Edits } from "../test-support/commit.ts";
import { TABLE, repo, table } from "./path-rows.ts";

test("新しい場所の行は、実装と一緒に足せる。すでにある場所の分類や種類まで変えると違反になる", async (t) => {
  await Promise.all([
    allowed(t, "新しい実装のフォルダーと README", {
      rows: { "packages/": "impl", "README.md": "free" },
      kinds: { "packages/": "product" },
      files: { "packages/a.ts": "1\n", "README.md": "1\n" },
    }),
    rejected(t, "新しい行のついでに、rules/ を free に変える", {
      rows: { "packages/": "impl", "rules/": "free" },
      files: { "packages/a.ts": "1\n" },
    }),
    rejected(t, "新しい行のついでに、すでにある src/ に変更の種類を書く", {
      rows: { "packages/": "impl" },
      kinds: { "src/": "product" },
      files: { "packages/a.ts": "1\n" },
    }),
  ]);
});

test("なくなった場所の行は、実装と一緒に消せる。ファイルが残る場所や、検査の行を消すと違反になる", async (t) => {
  await Promise.all([
    allowed(t, "src/ を packages/ に移し、行も移す", {
      rows: { "src/": null, "packages/": "impl" },
      files: { "src/a.ts": null, "packages/a.ts": "1\n" },
    }),
    rejected(t, "検査を行ごと消す", {
      rows: { "rules/": null },
      files: { "rules/x.rq": null },
    }),
    rejected(t, "検査を新しい free の場所に移す", {
      rows: { "rules2/": "free" },
      files: { "rules/x.rq": null, "rules2/x.rq": "\n" },
    }),
    rejected(t, "検査の行だけを消し、ファイルは残す", {
      before: { rows: { "src/auth/": "check" }, files: { "src/auth/b.ts": "1\n" } },
      rows: { "src/auth/": null },
    }),
    rejected(t, "実装の行だけを消し、ファイルは残す（外側の src/ も実装なので、分類は変わらない）", {
      before: { rows: { "src/x/": "impl" }, files: { "src/x/b.ts": "1\n" } },
      rows: { "src/x/": null },
    }),
  ]);
});

test("分類済みの場所の中にも、新しい場所の行を足せる。検査や契約の中を軽い分類にすると違反になる", async (t) => {
  await Promise.all([
    allowed(t, "free の docs/ の中に、実装のフォルダーを作る", {
      rows: { "docs/site/": "impl" },
      files: { "docs/site/a.ts": "1\n" },
    }),
    rejected(t, "検査の rules/ の中に、実装のフォルダーを作る", {
      rows: { "rules/x/": "impl" },
      files: { "rules/x/a": "1\n" },
    }),
    rejected(t, "契約の acceptance/ の中に、free のフォルダーを作る", {
      rows: { "acceptance/x/": "free" },
      files: { "acceptance/x/a": "1\n" },
    }),
    rejected(t, "すでにある検査 rules/x.rq を free にする", {
      rows: { "rules/x.rq": "free" },
      files: { "rules/x.rq": "2\n" },
    }),
  ]);
});

test("外側の場所の行は、中のファイルが分類済みなら足せる。分類がなかったファイルに当たると違反になる", async (t) => {
  await Promise.all([
    allowed(t, "分類済みの packages/rules/ の外側に、packages/ の行を足す", {
      before: { rows: { "packages/rules/": "check" }, files: { "packages/rules/r.rq": "1\n" } },
      rows: { "packages/": "impl" },
      files: { "packages/a.ts": "1\n" },
    }),
    rejected(t, "分類がなかった lib/ に行を足す", {
      before: { files: { "lib/gate.ts": "1\n" } },
      rows: { "lib/": "free" },
      files: { "lib/gate.ts": "2\n" },
    }),
  ]);
});

test("一緒に入れてよいのは ledger/paths.cue の行だけで、ほかの検査側の変更が混ざると違反になる", async (t) => {
  await Promise.all([
    // 分類が正しいかは、この検査では分からない。whyline route が、人に差分を全部読ませる。
    allowed(t, "新しい検査のフォルダーを、実装だと書いてしまう", {
      rows: { "checks/": "impl" },
      files: { "checks/a.ts": "1\n" },
    }),
    rejected(t, "新しい検査を、それを動かすタスクと一緒に足す", {
      rows: { "tools/": "impl" },
      files: { "tools/lint.ts": "1\n", "mise.toml": `[tasks.lint]\nrun = "node tools/lint.ts"\n` },
    }),
    rejected(t, "ledger/paths.cue に実装待ちの印も書く", {
      files: { [TABLE]: `${table({ "packages/": "impl" })}pending: "REQ-0001": true\n`, "packages/a.ts": "1\n" },
    }),
    rejected(t, "ledger/ の別のファイルに行を書く", {
      files: { "ledger/more.cue": `package ledger\npaths: "packages/": "impl"\n`, "packages/a.ts": "1\n" },
    }),
  ]);
});

// ---- 準備と読み取り ----

/** 分類の行（null は消す）と、変更の種類と、ファイル（null は消す）。 */
type Change = { rows?: Record<string, string | null>; kinds?: Record<string, string>; files?: Edits };
type Example = Change & { before?: { rows?: Record<string, string>; files?: Record<string, string> } };

/** before のリポジトリに、分類の変更と実装（src/a.ts）の変更を 1 つのコミットで入れる。はじめの分類は path-rows.ts の ROWS。 */
function changed(t: TestContext, { before = {}, rows, kinds, files }: Example) {
  const r = repo(t, { [TABLE]: table(before.rows), ...before.files });
  r.commit({ [TABLE]: table({ ...before.rows, ...rows }, kinds), "src/a.ts": "2\n", ...files });
  return r;
}

/** whyline check が通り、whyline route が、足した行を最初に見せて全部を読むように言う。 */
async function allowed(t: TestContext, name: string, example: Example): Promise<void> {
  const r = changed(t, example);
  const [checked, { route, reasons }] = [await r.check(), await r.route()];
  assertClean(checked, name);
  assert.equal(route, "diff", name);

  const added = Object.entries(example.rows ?? {}).filter(([, value]) => value !== null) as [string, string][];
  const first = reasons.slice(0, added.length);
  for (const [prefix, value] of added) {
    assert.ok(first.some((text) => text.includes(prefix) && text.includes(value)), `${name}: ${reasons.join("\n")}`);
  }
}

/** whyline check が、検査側と実装側を混ぜた変更（SPEC-2cmn）として 1 件の違反にする。 */
async function rejected(t: TestContext, name: string, example: Example): Promise<void> {
  const run = await changed(t, example).check();
  assert.equal(run.status, 1, `${name}: ${run.stderr}`);
  assert.equal(violations(run).filter(({ rule }) => rule === "SPEC-2cmn").length, 1, `${name}: ${run.lines.join("\n")}`);
}
