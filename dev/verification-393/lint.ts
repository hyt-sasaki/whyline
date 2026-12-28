// Compare positional diagnostics from the actual Oxlint CLI, including clear controls.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const source = [
  'declare let state: string;',
  'declare const windowMode: string;',
  'switch (state) {',
  '  case "paid": break;',
  '  case "prepaid": break;',
  '  case "queued": break;',
  '  default: break;',
  '}',
  'if (state === "draft") console.log("paid");',
  'if ("placed" !== state) console.log("draft");',
  'if (state == "paid") console.log("paid");',
  'if ("cancelled" != state) console.log(state);',
  'if (state < "draft") console.log(state);',
  'if ("draft" <= state) console.log(state);',
  'if (state > "paid") console.log(state);',
  'if ("paid" >= state) console.log(state);',
  'state = "paid";',
  'console.log("paid", { paid: "paid" });',
  '// if (state === "paid") { /* comment */ }',
  'if (state === "paid later") console.log("draft");',
  'if (state === "PAID") console.log("paid");',
  'console.log("paid" + state);',
  'if (state === "queued") console.log("paid");',
  'if (windowMode === "open") console.log("unrelated");',
  'if (state === `paid`) console.log(state);',
  'if (state === ("paid" as const)) console.log(state);',
  'declare const method: string;',
  'if (method === "card") console.log("bank");',
  'switch (method) {',
  '  case "bank": break;',
  '  default: break;',
  '}',
];

const expected = {
  order: ["4:case paid", "9:=== draft", "10:!== placed", "11:== paid", "12:!= cancelled",
    "13:< draft", "14:<= draft", "15:> paid", "16:>= paid", "24:=== open"],
  queue: ["6:case queued", "23:=== queued"],
  payment: ["28:=== card", "30:case bank"],
  empty: [],
};
type Diagnostic = {
  code: string; message: string; severity: string; filename: string;
  labels: [{ span: { line: number; column: number; length: number } }];
};
const cwd = mkdtempSync(join(tmpdir(), "whyline-393-oxlint-"));
const cli = resolve(import.meta.dirname, "../../node_modules/oxlint/bin/oxlint");
const options = { cwd, env: {}, encoding: "utf8", timeout: 15_000 } as const;
try {
  console.log(execFileSync(process.execPath, [cli, "--version"], options).trim());
  copyFileSync(join(import.meta.dirname, "rule.ts"), join(cwd, "rule.ts"));
  writeFileSync(join(cwd, "example.ts"), source.join("\n") + "\n");
  for (const graph of ["order", "queue", "payment", "empty"] as const) {
    const list = execFileSync(process.execPath, [join(import.meta.dirname, "names.ts"), graph], options).trim();
    const names: string[] = JSON.parse(list);
    const config = { jsPlugins: ["./rule.ts"], rules: { "probe/state-name": ["error", { names }] } };
    writeFileSync(join(cwd, ".oxlintrc.json"), JSON.stringify(config));
    const args = [cli, "-c", ".oxlintrc.json", "--format=json", "example.ts"];
    const result = spawnSync(process.execPath, args, options);
    if (result.error) throw result.error;
    assert.equal(result.stderr, "");
    const report = JSON.parse(result.stdout);
    assert.equal(report.number_of_files, 1);
    const diagnostics: Diagnostic[] = report.diagnostics;
    diagnostics.sort((a, b) => a.labels[0].span.line - b.labels[0].span.line);
    const hits = diagnostics.map(d => {
      assert.equal(d.filename, "example.ts");
      assert.equal(d.severity, "error");
      assert.equal(d.code, "probe(state-name)");
      const { line, column, length } = d.labels[0].span;
      const literal = source[line - 1].slice(column - 1, column - 1 + length);
      assert.equal(literal, JSON.stringify(d.message.split(" ")[1]));
      return line + ":" + d.message;
    });
    console.log(graph, list, "exit", result.status, "hits", hits.length, JSON.stringify(hits));
    assert.deepEqual(hits, expected[graph]);
    assert.equal(result.status, expected[graph].length ? 1 : 0);
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
