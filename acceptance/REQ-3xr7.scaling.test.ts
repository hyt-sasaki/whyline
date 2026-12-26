// REQ-3xr7: use the current ledger, and compare medians of three actual CLI invocations.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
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
  const times: { count: number; medianMs: number; trialsMs: number[] }[] = [];
  for (const scale of [2, 4, 8]) {
    while (generated < (scale - 1) * reqs.length) {
      const id = idAt(serial++);
      if (id in nodes) continue;
      // Synthetic rows add size, not new acceptance obligations for the original requirements.
      extras[id] = { ...reqs[generated++ % reqs.length], id, verify: "manual" };
    }
    writeFileSync(join(root, "ledger/scale.cue"), "package ledger\nnodes: " + JSON.stringify(extras));
    const trialsMs = Array.from({ length: 3 }, () => {
      const started = performance.now();
      const result = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "check", "--base", "HEAD"], {
        cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
      });
      const ms = performance.now() - started;
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr + result.stdout.slice(0, 1000));
      for (const line of result.stdout.trimEnd().split("\n")) {
        const { id } = JSON.parse(line) as { id?: string };
        assert.ok(id === undefined || !(id in extras), `synthetic REQ ${id} produced a finding`);
      }
      return ms;
    });
    times.push({ count: scale * reqs.length, medianMs: [...trialsMs].sort((a, b) => a - b)[1], trialsMs });
  }
  const [first, second, third] = times;
  const ratios = [second.medianMs / first.medianMs, third.medianMs / second.medianMs];
  const slope = (third.medianMs - first.medianMs) / (third.count - first.count);
  const countAt60Seconds = slope > 0 ? Math.round(first.count + (60_000 - first.medianMs) / slope) : null;
  t.diagnostic(JSON.stringify({ times, ratios, countAt60Seconds }));
  assert.ok(ratios.every((ratio) => ratio <= 2.5), "each doubling must take at most 2.5 times as long");
});
