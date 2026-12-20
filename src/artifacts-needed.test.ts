import assert from "node:assert/strict";
import { test } from "node:test";
import { artifactsStatus, missingArtifacts, neededArtifacts } from "../.github/workflows/artifacts-needed.ts";

const heading = "## 自動の検査のほかに確かめたこと";

test("#104 と同じ受け入れテスト・台帳の変更と手元確認が両方の Artifacts を求める", () => {
  assert.deepEqual(neededArtifacts(["acceptance/REQ-zdez.cannot-evaluate.test.ts", "ledger/specs.cue",
    "ledger/decisions.cue"], `## 外から見える振る舞いが変わるか、自動の検査のほかに確かめたこと\n\n- 確かめたこと：R2・Z3 の変異で落ちる。\n`), ["verification", "explainer"]);
});

test("#106 と同じ指示・スキルだけの変更と「なし」は Artifacts を求めない", () => {
  assert.deepEqual(neededArtifacts(["AGENTS.md", ".apm/skills/issue-pr-artifacts/SKILL.md"],
    `## 外から見える振る舞い／自動の検査のほかに確かめたこと\r\n<!-- テンプレートの案内 -->\r\n\r\nなし（文言だけの変更）\r\n`), []);
});

test("本文の見出しがない・空・コード例だけなら、確認なしとみなさない", () => {
  for (const body of ["", `${heading}\n\n## 次の節\nなし`, `~~~md\n${heading}\nなし\n~~~`]) {
    assert.deepEqual(neededArtifacts([], body), ["verification"]);
  }
});

test("対象外の似た名前と設定ファイルそのものを区別する", () => {
  const body = `${heading}\nなし`;
  assert.deepEqual(neededArtifacts(["docs/mise.toml", "package.json.bak", "src-other/test.ts"], body), []);
  for (const path of ["mise.toml", "package.json", ".github/workflows/check.yml", "src/main.ts"]) {
    assert.deepEqual(neededArtifacts([path], body), ["explainer"]);
  }
});

test("現 head に結び付く本文と印がそろわないと不足として扱う", () => {
  const head = "a".repeat(40);
  const evidence = { name: "verification", type: "generic", commit_oid: head, body: "検査結果" };
  const diagram = { name: "explainer", type: "embedded_html", commit_oid: head,
    body: `<!-- explainer-check: ok ${head} -->\n<html></html>` };
  assert.deepEqual(missingArtifacts(["verification", "explainer"], head, [evidence, diagram]), []);
  assert.deepEqual(missingArtifacts(["verification", "explainer"], head, [
    { ...evidence, commit_oid: null }, { ...diagram, body: "<html></html>" },
  ]), ["verification", "explainer"]);
  assert.deepEqual(missingArtifacts(["explainer"], head, [{ ...diagram, commit_oid: "b".repeat(40) }]), ["explainer"]);
  assert.throws(() => missingArtifacts(["explainer"], head, { message: "Forbidden" }), /一覧/);
});

test("印のない説明資料は、不足名と案内を含む pending になる", () => {
  const head = "a".repeat(40);
  const unstamped = { name: "explainer", type: "embedded_html", commit_oid: head, body: "<html></html>" };
  assert.deepEqual(artifactsStatus(["explainer"], head, [unstamped]), {
    state: "pending",
    description: "待ち：explainer。AGENTS.md「Issue と PR の Artifacts」を参照。",
  });
  assert.equal(artifactsStatus([], head, []).state, "success");
});
