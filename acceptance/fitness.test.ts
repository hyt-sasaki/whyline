import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { test } from "node:test";
import { parseSync, Visitor } from "oxc-parser";
import { exportExpression } from "../src/external/cue.ts";
import { acceptanceTests } from "../src/kernel/graph.ts";
import { fitness } from "./fitness.ts";
import { KIT } from "./run.ts";

// Making any field optional must break check:types, including fields inside measured.
type AllRequired<T extends Required<T>> = T;
type Measurement = AllRequired<Parameters<typeof fitness>[1]>;
const measured: AllRequired<Measurement["measured"]> = {
  env: "手元", when: "テストのたび", state: "変更前と変更後\n各 3 回",
};
const sample = {
  name: "CPU 時間の倍率", kind: "上限", measured,
  whenExceeded: "件数ごとの CPU 時間を比べてください。", retireWhen: "全件検査をやめたとき",
  value: 2.5, limit: 2.5, unit: "倍",
} as const;

test("the limit is inclusive and the entire measurement is one JSON diagnostic", () => {
  const lines: string[] = [];
  fitness({ diagnostic: line => lines.push(line) }, { ...sample, for: "SPEC-3xr7" });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /[\r\n]/);
  assert.deepEqual(JSON.parse(lines[0]), { ...sample, for: "SPEC-3xr7" });
});

test("an exceeded limit reports the measurement before failing with the next action", () => {
  const lines: string[] = [];
  assert.throws(() => fitness({ diagnostic: line => lines.push(line) }, { ...sample, value: 2.6, for: "SPEC-3xr7" }), {
    message: "CPU 時間の倍率（SPEC-3xr7）の測定値は 2.6 倍、限度は 2.5 倍。件数ごとの CPU 時間を比べてください。",
  });
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).value, 2.6);
});

test("a trend only reports, a prohibition allows zero, and a count must not grow", () => {
  const t = { diagnostic: () => {} };
  fitness(t, { ...sample, kind: "推移", value: 3, for: "CHAR-98yf" });
  fitness(t, { ...sample, kind: "禁止", value: 0, limit: 0, for: "SPEC-3a8s" });
  assert.throws(() => fitness(t, { ...sample, kind: "禁止", value: 1, limit: 0, for: "SPEC-3a8s" }));
  assert.throws(() => fitness(t, { ...sample, kind: "減る一方", value: 3, for: "SPEC-3xr7" }));
});

// Test files run in separate processes. Read the calls without running the measurements a second time.
function targets(file: string, source: string): string[] {
  if (!source.includes("fitness")) return [];
  const { program, errors, module } = parseSync(file, source);
  assert.deepEqual(errors, [], file);
  const names = new Set(module.staticImports.flatMap(i => i.entries)
    .filter(e => e.importName.name === "fitness").map(e => e.localName.value));
  const ids: string[] = [];
  new Visitor({
    CallExpression({ callee, arguments: args }) {
      const named = callee.type === "Identifier" && names.has(callee.name);
      const member = callee.type === "MemberExpression" && callee.property.type === "Identifier" && callee.property.name === "fitness";
      if (!named && !member) return;
      const input = args[1];
      // A later spread can overwrite an earlier ID.
      const field = input?.type === "ObjectExpression" && input.properties.findLast(p => {
        if (p.type === "SpreadElement") return true;
        return p.key.type === "Identifier" ? p.key.name === "for" : p.key.type === "Literal" && p.key.value === "for";
      });
      assert.ok(field && field.type === "Property" && field.value.type === "Literal" && typeof field.value.value === "string",
        `${file}: fitness の for に番号を文字列で直接書いてください。`);
      ids.push(field.value.value);
    },
  }).visit(program);
  return ids;
}

test("all fitness targets exist in the ledger and tests with a requirement name it directly", () => {
  const nodes = JSON.parse(exportExpression(["./ledger"], "nodes", { cwd: KIT })) as Record<string, { kind: string }>;
  function check(file: string, source: string, req?: string) {
    const ids = targets(file, source);
    for (const id of ids) {
      assert.ok(["Req", "Spec", "Characteristic"].includes(nodes[id]?.kind),
        `${file}: ${id} は定義にありません。fitness の for に REQ、SPEC、または要件がない場合だけ CHAR を指定してください。`);
      if (req) assert.equal(id, req, `${file}: fitness の for を ${id} から ${req} に直してください。`);
    }
    return ids;
  }
  const example = 'import { fitness as measure } from "./fitness.ts"; measure(t, { for: "CHAR-98yf" });';
  assert.deepEqual(check("example.ts", example), ["CHAR-98yf"]);
  assert.throws(() => check("example.ts", example, "SPEC-3xr7"), /CHAR-98yf から SPEC-3xr7/);
  assert.throws(() => check("example.ts", example + 'measure(t, { for: "REQ-0000" });'), /REQ-0000 は定義にありません/);
  assert.throws(() => check("example.ts", example + "measure(t, { for: id });"), /直接書いて/);
  const ids = acceptanceTests(KIT).flatMap(({ path, req }) => {
    const found = check(basename(path), readFileSync(path, "utf8"), req);
    return req ? found : [];
  });
  assert.ok(ids.includes("SPEC-3xr7"));
});
