// SPEC-3xr7：要件が増えても、whyline check の時間が件数にほぼ比例して増えるだけで済むようにする。
// 防ぐ失敗：要件どうしを総当たりで比べる処理が入り、件数が倍になると時間が 4 倍になる。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fitness } from "./fitness.ts";
import { KIT, tempDir } from "../test-support/run.ts";

test("要件が 2 倍に増えても、whyline check の CPU 時間は 2.5 倍までに収まる", (t) => {
  const ledger = ledgerCopy();
  // 件数ごとに続けて測ると、一時的な負荷が 1 つの件数にだけ偏る。3 つの件数を順に測ることを 3 回繰り返す。
  const sizes = [2, 4, 8].map((scale) => ({ scale, trialsMs: [] as number[] }));
  for (let trial = 0; trial < 3; trial++) {
    for (const { scale, trialsMs } of sizes) trialsMs.push(ledger.cpuMsOfCheck(scale));
  }

  const times = sizes.map(({ scale, trialsMs }) => ({ count: ledger.count(scale), medianMs: median(trialsMs), trialsMs }));
  const [first, second, third] = times;
  const ratios = [second.medianMs / first.medianMs, third.medianMs / second.medianMs];
  t.diagnostic(JSON.stringify({ times, ratios, countAt60Seconds: countAt60Seconds(first, third) }));
  fitness(t, {
    name: "REQ の件数を倍にしたときの whyline check の CPU 時間の最大倍率",
    for: "SPEC-3xr7",
    kind: "上限",
    measured: {
      env: "手元の検査と CI",
      when: "受け入れテストのたび",
      state: "現在の REQ 件数の 2 倍、4 倍、8 倍を順に 3 回ずつ測り、CPU 時間の中央値を隣り合う件数で比べる",
    },
    whenExceeded: "src/ と rules/ の変更から、REQ どうしを総当たりで比べる処理を探し、件数に比例する時間で済むように直してください。超えた区間は ratios にあります。",
    retireWhen: "whyline check が REQ を全件検査しなくなったとき",
    value: Math.max(...ratios),
    limit: 2.5,
    unit: "倍",
  });
});

// ---- 準備と計測 ----

type Req = { kind: string; id: string };
type Time = { count: number; medianMs: number };

/** whyline 自身の定義ファイルの複製。要件を何倍かに増やして、whyline check の時間を測る。 */
function ledgerCopy() {
  const root = tempDir("scaling");
  // 要件が参照する、受け入れテスト、ルール、レビューの観点も写す。
  for (const path of ["ledger", "acceptance", "rules", ".apm/skills/design-viewpoints/viewpoints"]) {
    cpSync(join(KIT, path), join(root, path), { recursive: true });
  }
  const git = (...args: string[]) => { execFileSync("git", args, { cwd: root, stdio: "ignore" }); };
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "measure");

  const nodes = JSON.parse(
    execFileSync("cue", ["export", "./ledger", "-e", "nodes", "--out", "json"], { cwd: KIT, encoding: "utf8" }),
  ) as Record<string, Req>;
  const reqs = Object.values(nodes).filter(({ kind }) => kind === "Req");
  assert.ok(reqs.length > 0);
  const count = (scale: number) => scale * reqs.length;

  return {
    count,
    /** 要件を scale 倍にして whyline check を 1 回動かし、使った CPU 時間を返す。 */
    cpuMsOfCheck(scale: number): number {
      const added = copiesOf(reqs, count(scale - 1), nodes);
      writeFileSync(join(root, "ledger/scale.cue"), "package ledger\nnodes: " + JSON.stringify(added));
      const { cpuMs, ids } = measuredCheck(root);
      for (const id of ids) assert.ok(!(id in added), `増やした要件 ${id} に違反などが出た`);
      return cpuMs;
    },
  };
}

/** 要件を順に写して、まだ使っていない ID を付ける。受け入れテストを求められないように、確かめ方は manual にし、理由の決定も 1 件足す。 */
function copiesOf(reqs: Req[], count: number, taken: object): Record<string, object> {
  const copies: Record<string, object> = {};
  for (let serial = 0, made = 0; made < count; serial++) {
    const id = idAt(serial);
    if (!(id in taken)) copies[id] = { ...reqs[made++ % reqs.length], id, verify: "manual" };
  }
  copies["DEC-zzzz"] = { kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: Object.keys(copies) };
  return copies;
}

function idAt(serial: number): string {
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
  return "REQ-" + [15, 10, 5, 0].map((shift) => alphabet[serial >> shift & 31]).join("");
}

/**
 * whyline check を動かし、CPU 時間と、結果に出た ID を返す。
 * 経過時間はほかのテストの負荷で伸びる（1.2 倍のはずの所が 3.7 倍になったことがある）ので、CPU 時間を測る。
 */
function measuredCheck(root: string): { cpuMs: number; ids: string[] } {
  // sh の times は、最後の行に、whyline とそこから呼んだコマンドの CPU 時間を出す。
  const { error, status, stdout, stderr } = spawnSync("sh", [
    "-c", '"$@"; status=$?; times >&2; exit $status', "sh",
    process.execPath, join(KIT, "src/main.ts"), "check", "--base", "HEAD",
  ], {
    cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    timeout: 120_000, // 止まったときのため。遅い環境では、いちばん大きい件数に 30 秒以上かかる。
  });
  assert.ifError(error);
  assert.equal(status, 0, stderr + stdout.slice(0, 1000));

  const spent = /(\d+)m([\d.]+)s (\d+)m([\d.]+)s\n$/.exec(stderr);
  assert.ok(spent, stderr);
  const [userMin, userSec, systemMin, systemSec] = spent.slice(1).map(Number);
  return {
    cpuMs: Math.round(((userMin + systemMin) * 60 + userSec + systemSec) * 1000),
    ids: stdout.trimEnd().split("\n").flatMap((line) => (JSON.parse(line) as { id?: string }).id ?? []),
  };
}

const median = (three: number[]) => three.toSorted((a, b) => a - b)[1];

/** 同じ割合で増え続けたときに、60 秒に届く件数。参考として出すだけで、合否には使わない。 */
function countAt60Seconds(first: Time, last: Time): number | null {
  const msPerReq = (last.medianMs - first.medianMs) / (last.count - first.count);
  return msPerReq > 0 ? Math.round(first.count + (60_000 - first.medianMs) / msPerReq) : null;
}
