import assert from "node:assert/strict";
import { test } from "node:test";
import { neededArtifacts } from "./artifacts-needed.ts";

const heading = "## 外から見える振る舞いが変わるか";
const unchanged = "- [x] 変わらない";
const changed = "- [x] 変わる";
const docs = ["AGENTS.md", ".github/pull_request_template.md"];

test("#160 のように文書だけでも「変わる」を選べば explainer が要る", () => {
  const body = `${heading}\n- [ ] 変わらない\n${changed}。PR 作成時の案内が変わります。`;
  assert.deepEqual(neededArtifacts(docs, body), ["explainer"]);
});

test("#93 のようにスキルだけで「変わらない」を選べば資料は要らない", () => {
  const body = [heading, "<!-- 一方を選ぶ -->", "", "- [X] 変わらない（文言だけ、または中身だけを直す）",
    "- [ ] 変わる（手元で確かめたことを explainer に書く）"].join("\r\n");
  assert.deepEqual(neededArtifacts([".apm/skills/issue-pr-artifacts/SKILL.md"], body), []);
});

test("#104 と同じ受け入れテストと定義ファイルの変更には、本文によらず explainer だけが要る", () => {
  const paths = ["acceptance/SPEC-zdez.cannot-evaluate.test.ts", "ledger/specs.cue", "ledger/decisions.cue"];
  for (const body of ["", `${heading}\n${unchanged}`, `${heading}\n${changed}`]) {
    assert.deepEqual(neededArtifacts(paths, body), ["explainer"]);
  }
});

test("対象の節がない、選択なし、両方を選択した場合は explainer が要る", () => {
  for (const body of [
    "", unchanged, `${heading}\n- [ ] 変わらない\n- [ ] 変わる`,
    `${heading}\n${unchanged}\n${changed}`, `${heading}\n${changed}\n${unchanged}`,
    `${heading}\n##\n${unchanged}`, `<!-- ${heading} -->\n${unchanged}`,
    `${heading}\n- [x] 変わらないとは限らない`,
  ]) assert.deepEqual(neededArtifacts(docs, body), ["explainer"], body);
});

test("コメント、コードブロック、引用、別の節のチェックは選択に含めない", () => {
  for (const example of [
    "<!--\n例\nCHECK\n-->", "<!-- CHECK -->", "```md\nCHECK\n```", "~~~~md\n~~~\nCHECK\n~~~~",
    "    CHECK", "<pre><code>\nCHECK\n</code></pre>", "> CHECK", "## 別の節\nCHECK",
  ]) {
    const hidden = `${heading}\n\n${example.replace("CHECK", unchanged)}`;
    assert.deepEqual(neededArtifacts(docs, hidden), ["explainer"], hidden);
    const visible = `${heading}\n${unchanged}\n\n${example.replace("CHECK", changed)}`;
    assert.deepEqual(neededArtifacts(docs, visible), [], visible);
  }
});

test("コード例の中の見出しやコメント開始記号は、その後の選択に影響しない", () => {
  assert.deepEqual(neededArtifacts(docs, `~~~\n${heading}\n~~~\n${unchanged}`), ["explainer"]);
  assert.deepEqual(neededArtifacts(docs, `~~~\n<!--\n~~~\n${heading}\n${unchanged}`), []);
  assert.deepEqual(neededArtifacts(docs, `${heading}\n<!--\n${unchanged}`), ["explainer"]);
});

test("対象外の似た名前と設定ファイルそのものを区別する", () => {
  const body = `${heading}\n${unchanged}`;
  assert.deepEqual(neededArtifacts(["docs/mise.toml", "package.json.bak", "src-other/test.ts"], body), []);
  for (const path of ["mise.toml", "package.json", ".github/workflows/check.yml", "src/main.ts",
    "dev/check.ts", "config/file.cue", "fixtures/case.json", "rules/rule.rq", "acceptance/a.test.ts", "ledger/specs.cue"]) {
    assert.deepEqual(neededArtifacts([path], body), ["explainer"], path);
  }
});
