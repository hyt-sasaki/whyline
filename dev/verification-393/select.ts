// Parse fixtures as data. No product module is evaluated, even when it throws.
import assert from "node:assert/strict";
import { parseSync } from "oxc-parser";

const kit = "@whyline/kit/domain";
const target = (name: string | null) => name === "defineWorkflow" || name === "defineExtensionPoint";
const samples: [label: string, source: string, expectedDirect: boolean, expectedReExport?: boolean][] = [
  ["named", 'import {defineWorkflow} from "@whyline/kit/domain"; defineWorkflow({});', true],
  ["alias", 'import {defineWorkflow as flow} from "@whyline/kit/domain"; flow({});', true],
  ["extension", 'import {defineExtensionPoint as ext} from "@whyline/kit/domain"; ext({});', true],
  ["relay", 'export {defineWorkflow as flow} from "@whyline/kit/domain";', false, true],
  ["via-relay", 'import {flow} from "./relay.ts"; flow({});', false],
  ["star", 'export * from "@whyline/kit/domain";', false],
  ["type", 'import type {defineWorkflow} from "@whyline/kit/domain";', false],
  ["inline-type", 'import {type defineExtensionPoint as ext} from "@whyline/kit/domain";', false],
  ["type-export", 'export type {defineWorkflow} from "@whyline/kit/domain";', false],
  ["mixed", 'import {type defineWorkflow, defineExtensionPoint as ext} from "@whyline/kit/domain"; ext({});', true],
  ["namespace", 'import * as kit from "@whyline/kit/domain"; kit.defineWorkflow({});', false],
  ["dynamic", 'const kit = await import("@whyline/kit/domain"); kit.defineWorkflow({});', false],
  ["other-source", 'import {defineWorkflow} from "./other.ts"; defineWorkflow({});', false],
  ["query", 'import {defineQuery as defineWorkflow} from "@whyline/kit/domain"; defineWorkflow({});', false],
  ["unused", 'import {defineWorkflow} from "@whyline/kit/domain"; throw new Error("not executed");', true],
  ["plain", 'export const text = "defineWorkflow"; // defineExtensionPoint', false],
  ["index", 'export {orderFlow} from "./workflow.ts";', false],
  ["workflow", 'import {defineWorkflow as flow} from "@whyline/kit/domain"; export const orderFlow = flow({});', true],
];

const directFiles = new Set<string>();
const reExports = new Set<string>();
console.log("file direct named-re-export | source / imported -> local or exported / kind");
for (const [label, source, expectedDirect, expectedReExport = false] of samples) {
  const { module, errors } = parseSync("src/order/domain/" + label + ".ts", source);
  assert.deepEqual(errors, [], label);
  const imports = module.staticImports.flatMap(({ moduleRequest, entries }) =>
    entries.map(entry => ({ from: moduleRequest.value, ...entry })));
  const exports = module.staticExports.flatMap(item => item.entries).filter(entry => entry.moduleRequest);
  const direct = imports.some(entry => entry.from === kit && !entry.isType && target(entry.importName.name));
  const relay = exports.some(entry => entry.moduleRequest?.value === kit &&
    !entry.isType && target(entry.importName.name));
  const evidence = [
    ...imports.map(e => [e.from, e.importName.name ?? e.importName.kind, "->", e.localName.value, e.isType ? "type" : "value"]),
    ...exports.map(e => [e.moduleRequest?.value, e.importName.name ?? e.importName.kind,
      "->", e.exportName.name ?? "*", e.isType ? "export-type" : "export-value"]),
    ...module.dynamicImports.map(() => ["dynamic import"]),
  ];
  console.log(label, direct, relay, "|", evidence.map(e => e.join(" ")).join(", ") || "-");
  assert.equal(direct, expectedDirect, label);
  assert.equal(relay, expectedReExport, label);
  if (direct) directFiles.add("./" + label + ".ts");
  if (relay) reExports.add("./" + label + ".ts");
}

// Just the two explicit one-hop edges in these fixtures, not a general resolver.
const links = (label: string) => {
  const [, source] = samples.find(row => row[0] === label)!;
  return parseSync(label + ".ts", source).module;
};
const path = links("index").staticExports[0].entries[0].moduleRequest!.value;
const from = links("via-relay").staticImports[0].moduleRequest.value;
assert.ok(directFiles.has(path) && reExports.has(from));
console.log("index ->", path, "direct=true; via-relay ->", from, "named-re-export=true");
const broken = parseSync("index.ts", "import {");
assert.ok(broken.errors.length > 0);
console.log("syntax-error | undecided:", broken.errors[0].message);
console.log(samples.length, "valid fixtures + 1 syntax error");
