// SPEC-b2ks：積んだ PR の上のブランチに、下のブランチの名前を Git の設定で書くと、手元の検査とフックは下のブランチと比べる。
// 防ぐ失敗：検査の PR に積んだ実装の PR で、下の PR の変更も数え、実装の編集を止める。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { afterEditAnswer, LATE } from "../src/external/agent-hook.ts";
import { commit, git } from "../test-support/commit.ts";
import { inTime } from "../test-support/hook-in-time.ts";
import { GOAL, GROUP, KIT, REQ, TESTED, assertClean, check, cli, ledger, makeRepo, runTests, violations } from "../test-support/run.ts";
import { guard, reason } from "./shell.ts";

const IMPLEMENTATION = "src/b.ts";
const CHECK_SIDE = "acceptance/new.test.ts";
const TEST_FILE = "acceptance/REQ-0003.upper.test.ts";
/** 上の PR の src/upper.ts が入ると落ちるテスト。 */
const fallsWithUpper = `import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
test("src/upper.ts がないあいだは通る", () => { assert.ok(!existsSync("src/upper.ts")); });
`;
const denies = (program: string) => `package policy

deny contains "使えません" if {
	some command in input.commands
	command.argv[0] == "${program}"
}
`;

test("下のブランチを設定に書くと、検査、区分、テスト、編集の前後のフックが、下のブランチと比べる", () => {
  // GIVEN: 検査側だけを変えた下のブランチに積んだ、まだ何も変えていない上のブランチ
  const dir = stacked();
  // THEN: 下のブランチの変更も数えて、実装側の編集を止める
  assert.match(beforeEdit(dir, IMPLEMENTATION), /src\/b\.ts/);

  // WHEN: 下のブランチの名前を設定に書く
  git(dir, "config", "branch.upper.whylineBase", "lower");
  // THEN: 実装側を編集できる
  assert.equal(beforeEdit(dir, IMPLEMENTATION), "");

  // WHEN: 実装側の変更をコミットする
  commit(dir, { "src/upper.ts": "export {};\n" });
  // THEN: 検査側の編集を止める
  assert.match(beforeEdit(dir, CHECK_SIDE), /acceptance\/new\.test\.ts/);
  // THEN: 下のブランチの変更を数えないので、検査にも、編集のあとのフックにも、違反が出ない
  assertClean(check(dir));
  assert.equal(afterEdit(dir), "");
  // THEN: 区分は、--base で下のブランチを選んだときと同じになる
  assert.deepEqual(cli(dir, ["route"]), cli(dir, ["route", "--base", "lower"]));
  // THEN: 下のブランチで通っていたテストが落ちたので、実装待ちの印を案内しない（SPEC-sp31）
  assert.deepEqual(violations(runTests(dir)).map(({ fix }) => fix.includes("ledger/pending/REQ-0003.cue")), [false]);

  // WHEN: --base で main を選ぶ
  // THEN: 設定よりも --base を使い、2 つのブランチの変更を合わせて数える
  assert.deepEqual(violations(cli(dir, ["check", "--base", "main"])).map(({ rule }) => rule), ["SPEC-2cmn"]);
});

test("設定がないとき、下のブランチがないとき、下のブランチが main に入ったときは、main と比べる", () => {
  // GIVEN: 検査側だけを変えた下のブランチに、実装側だけを変えた上のブランチを積んだ
  const dir = stacked();
  commit(dir, { "src/upper.ts": "export {};\n" });
  // 変更が片方の側だけなら、逆の側の編集が止まる。main と比べると両方の側の変更があるので、止まらない（SPEC-avk3）。
  const stops = () => beforeEdit(dir, CHECK_SIDE) !== "";

  assert.equal(stops(), false, "設定がない");
  git(dir, "config", "branch.upper.whylineBase", "lower");
  assert.equal(stops(), true, "下のブランチと比べる");

  git(dir, "branch", "-m", "lower", "renamed");
  assert.equal(stops(), false, "設定に書いた名前のブランチがない");
  git(dir, "branch", "-m", "renamed", "lower");

  git(dir, "switch", "-qc", "other");
  assert.equal(stops(), false, "設定のない別のブランチ");

  // WHEN: main が下のブランチを取り込み、検査側をもう 1 つ変えて進み、上のブランチがその main を取り込む
  git(dir, "switch", "-q", "main");
  merge(dir, "lower");
  commit(dir, { "acceptance/later.ts": "export {};\n" });
  git(dir, "update-ref", "refs/remotes/origin/main", "main");
  git(dir, "switch", "-q", "upper");
  merge(dir, "main");
  // THEN: 下のブランチと比べると acceptance/later.ts も数える。main と比べるので、実装側の変更だけになる
  assert.equal(stops(), true, "下のブランチが main に入った");
});

test("コマンドを止めるルールは、下のブランチで緩めても、main の policy/ を読む", async () => {
  // GIVEN: main の policy/ が deploy を止め、下のブランチが、止めるコマンドを other に替えた
  const dir = stacked({ "policy/a.rego": denies("deploy") }, { "policy/a.rego": denies("other") });
  git(dir, "config", "branch.upper.whylineBase", "lower");
  // 設定が効いていることを、先に確かめる。
  assert.equal(beforeEdit(dir, IMPLEMENTATION), "");

  // THEN: deploy は止まったままで、下のブランチのルールはまだ効かない
  assert.notEqual(reason(await guard(dir, "deploy"), "deploy"), undefined);
  assert.equal(reason(await guard(dir, "other"), "other"), undefined);
});

// ---- 準備と操作 ----

/** main に、検査側（acceptance/ と policy/）だけを変えた lower を積み、そこから切ったばかりの upper を開いて返す。 */
function stacked(main: Record<string, string> = {}, lower: Record<string, string> = {}): string {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, TESTED, GROUP.replace('"REQ-0001"', '"REQ-0001", "REQ-0003"'),
      `paths: {"ledger/": "contract", "acceptance/": "contract", "policy/": "check", "src/": "impl"}`,
      `reads: {"ledger/": "summary", "acceptance/": "diff", "src/": "drift"}`),
    "acceptance/first.ts": "export {};\n",
    "policy/README.md": "ルールを置く\n",
    "src/b.ts": "export {};\n",
    ...main,
  });
  git(dir, "switch", "-qc", "lower");
  commit(dir, { [TEST_FILE]: fallsWithUpper, ...lower });
  git(dir, "switch", "-qc", "upper");
  return dir;
}

function merge(dir: string, branch: string) {
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "merge", "-q", "--no-ff", "-m", "merge", branch);
}

/** Claude Code が 1 つのファイルを編集したときに、フックへ渡すもの。 */
const edited = (dir: string, event: "PreToolUse" | "PostToolUse", path: string) => JSON.stringify({
  cwd: dir, hook_event_name: event, tool_name: "Edit", tool_input: { file_path: join(dir, path), old_string: "a", new_string: "b" },
});

/** 編集の前のフック（SPEC-avk3）が出すもの。止めなければ空。 */
function beforeEdit(dir: string, path: string): string {
  const { status, lines, stderr } = cli(dir, ["guard"], { input: edited(dir, "PreToolUse", path) });
  assert.equal(status, 0, stderr);
  return lines.join("\n");
}

/** 編集のあとのフック（REQ-x7kd）が、エージェントに届ける文。違反がなければ空。 */
function afterEdit(dir: string): string {
  const { status, stdout, stderr } = inTime(LATE, () => spawnSync(process.execPath, [join(KIT, "src/edit-feedback.ts")], {
    cwd: dir, encoding: "utf8", timeout: 30_000, input: edited(dir, "PostToolUse", IMPLEMENTATION),
  }));
  assert.equal(status, 0, stderr);
  return stdout && afterEditAnswer(stdout);
}
