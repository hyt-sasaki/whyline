import assert from "node:assert/strict";
import type { TestContext } from "node:test";

type Measurement = {
  name: string;
  for: `${"REQ" | "SPEC" | "CHAR"}-${string}`;
  measured: { env: string; when: string; state: string };
  // 測り直し方ではなく、何を変えれば値が下がるかを書く
  whenExceeded: string;
  retireWhen: string;
  value: number;
  unit: string;
} & ({ kind: "上限" | "減る一方" | "推移"; limit: number } | { kind: "禁止"; limit: 0 });

// Write the ID directly in the test so fitness.test.ts can check all references in one CUE export.
export function fitness(t: Pick<TestContext, "diagnostic">, measurement: Measurement): void {
  const { name, for: id, kind, value, limit, unit, whenExceeded } = measurement;
  t.diagnostic(JSON.stringify(measurement));
  assert.ok(Number.isFinite(value) && Number.isFinite(limit) && (kind === "推移" || value <= limit),
    `${name}（${id}）の測定値は ${value} ${unit}、限度は ${limit} ${unit}。${whenExceeded}`);
}
