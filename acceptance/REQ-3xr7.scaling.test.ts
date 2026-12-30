// REQ-3xr7: use the current ledger, and compare medians of three actual CLI invocations.
// The other acceptance tests run at the same time. Their load stretches the elapsed time of some sizes and not others
// (one doubling measured 3.7 times instead of 1.2), so this measures CPU time and takes the sizes in turn.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fitness } from "./fitness.ts";
import { KIT } from "./run.ts";

const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";
const idAt = (n: number) => "REQ-" + [15, 10, 5, 0].map((shift) => alphabet[n >> shift & 31]).join("");

test("doubling the number of REQs between 2, 4 and 8 copies takes at most 2.5 times as long", (t) => {
  const nodes = JSON.parse(execFileSync("cue", ["export", "./ledger", "-e", "nodes", "--out", "json"], {
    cwd: KIT, encoding: "utf8",
  })) as Record<string, { kind: string; id: string }>;
  const reqs = Object.values(nodes).filter((node) => node.kind === "Req");
  assert.ok(reqs.length > 0);
  const root = mkdtempSync(join(tmpdir(), "whyline-scaling-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(KIT, "ledger"), join(root, "ledger"), { recursive: true });
  cpSync(join(KIT, "acceptance"), join(root, "acceptance"), { recursive: true });
  cpSync(join(KIT, "rules"), join(root, "rules"), { recursive: true });
  // Characteristics point at review viewpoints, which are read from the skill directory.
  const viewpoints = ".apm/skills/design-viewpoints/viewpoints";
  cpSync(join(KIT, viewpoints), join(root, viewpoints), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "--allow-empty", "-qm", "measure");
  const extras: Record<string, object> = {};
  let serial = 0;
  let generated = 0;
  const sizes = [2, 4, 8].map((scale) => {
    while (generated < (scale - 1) * reqs.length) {
      const id = idAt(serial++);
      if (id in nodes) continue;
      // Synthetic rows add size, not new acceptance obligations for the original requirements.
      extras[id] = { ...reqs[generated++ % reqs.length], id, verify: "manual" };
    }
    return { count: scale * reqs.length, rows: "package ledger\nnodes: " + JSON.stringify(extras), trialsMs: [] as number[] };
  });
  for (let trial = 0; trial < 3; trial++) {
    for (const { rows, trialsMs } of sizes) {
      writeFileSync(join(root, "ledger/scale.cue"), rows);
      // The last line of `times` is the user and system time of whyline and the processes it waited for.
      // The timeout only stops a hang. Slow environments under load need more than 30 seconds for the largest size.
      const result = spawnSync("sh", ["-c", '"$@"; status=$?; times >&2; exit $status', "sh",
        process.execPath, join(KIT, "src/main.ts"), "check", "--base", "HEAD"], {
        cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr + result.stdout.slice(0, 1000));
      for (const line of result.stdout.trimEnd().split("\n")) {
        const { id } = JSON.parse(line) as { id?: string };
        assert.ok(id === undefined || !(id in extras), `synthetic REQ ${id} produced a finding`);
      }
      const spent = /(\d+)m([\d.]+)s (\d+)m([\d.]+)s\n$/.exec(result.stderr);
      assert.ok(spent, result.stderr);
      const [userMin, userSec, systemMin, systemSec] = spent.slice(1).map(Number);
      trialsMs.push(Math.round(((userMin + systemMin) * 60 + userSec + systemSec) * 1000));
    }
  }
  const times = sizes.map(({ count, trialsMs }) => ({ count, medianMs: trialsMs.toSorted((a, b) => a - b)[1], trialsMs }));
  const [first, second, third] = times;
  const ratios = [second.medianMs / first.medianMs, third.medianMs / second.medianMs];
  const slope = (third.medianMs - first.medianMs) / (third.count - first.count);
  const countAt60Seconds = slope > 0 ? Math.round(first.count + (60_000 - first.medianMs) / slope) : null;
  t.diagnostic(JSON.stringify({ times, ratios, countAt60Seconds }));
  fitness(t, {
    name: "REQ の件数を倍にしたときの whyline check の CPU 時間の最大倍率",
    for: "REQ-3xr7",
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
