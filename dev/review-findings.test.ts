import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkFindings, guidance } from "./review-findings.ts";

const review = "検査の担当のレビュー";
const reply = "検査の担当：";
const fields = "種類: 手順の抜け\n防ぎ方: 文章 #142";
const request = `${review}\n## 直してほしいこと\n`;

// 当時の項目と、直さなくてよい箇所を区別するのに必要な抜粋だけを残す。
for (const [pr, before, after] of [
  [91, `${review}。\n直してほしいのは 1 の本文だけ。2〜4 は任意。\n**1. 本文：外から見える振る舞いの分け方（要修正）**`,
    "**2. `deferred_by` が指す決定の status（任意・質問）**"],
  [115, review + "：直してほしい点が 1 件あります（ほかは問題ありません）\n## 直してほしいこと（1 件）\n1. **使いにくさ：`explainer` が載っていない。**",
    "## 問題ないと判断したこと"],
  [119, `${review}（87e05da）\n## 使いにくさ（直してほしい）\n1. **root で動く環境では検査が起動しません。**`,
    "## 提案（止めない）\n2. `explainer:check:test` は `mise run check` にも CI にも入っていないので、壊れても気づけません。"],
  [129, review + "：直してほしい点が 1 件あります（ほかは問題ありません）\n## 直してほしいこと（1 件）\n1. **使いにくさ：AGENTS.md から、Artifacts に何を書くかが消えた。**\n   - `explainer`：構成と検査は `issue-pr-artifacts` スキルに従う。",
    "## 問題ないと判断したこと"],
] as const) {
  test(`#${pr} の要修正は1件。その項目にだけ種類と防ぎ方を足せば通る`, () => {
    const errors = checkFindings(`${before}\n\n${after}`);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /種類・防ぎ方/);
    assert.deepEqual(checkFindings(`${before}\n${fields}\n\n${after}`), []);
  });
}

test("#125 の修正要求なしと次の Issue の候補は対象外", () => {
  const body = `${review}（head 122534e）\n\n結論：マージしてよいと考えます。直してほしい点はありません。\n\n## 次の Issue の候補（このPRでは直さなくてよい）`;
  assert.deepEqual(checkFindings(body), []);
});

test("「なし」と任意の提案を除き、番号付きの要修正の見出しも別々に確かめる", () => {
  assert.deepEqual(checkFindings(review + "\n## 直してほしいこと（なし）"), []);
  assert.deepEqual(checkFindings(request + "なし。\n## 次の Issue の候補\n- 提案"), []);
  assert.deepEqual(checkFindings(request + "- 特になし"), []);
  assert.deepEqual(checkFindings(request + "- 本文（任意）\n- 任意：見本"), []);
  assert.equal(checkFindings(request + "- 任意の文字列を認めている\n- 次の指摘\n" + fields).length, 1);
  const headings = review + "\n## 1. 本文（要修正）\n## 2. テスト（要修正）\n" + fields;
  assert.match(checkFindings(headings)[0], /^2 行目/);
});

test("箇条書きのない修正要求も節ごとに確かめ、コメントで元の行番号をずらさない", () => {
  const first = request + "説明を直してください。\n";
  const second = "## 要修正\nテストを直してください。\n";
  assert.equal(checkFindings(first + second).length, 2);
  assert.match(checkFindings(first + second + fields)[0], /^2 行目/);
  assert.match(checkFindings(first + fields + "\n<!--\n補足\n-->\n" + second)[0], /^9 行目/);
  assert.deepEqual(checkFindings(first + fields + "\n" + second + fields), []);
  assert.deepEqual(checkFindings(request + "### 本文（要修正）\n" + fields + "\n### テスト（要修正）\n" + fields), []);
  assert.deepEqual(checkFindings(request + "要修正：本文\n" + fields), []);
  assert.deepEqual(checkFindings(request + "### 任意\n- メモ"), []);
});

test("同じ節の別の指摘や次の節の欄、任意の提案を流用しない", () => {
  const body = request + "1. 本文\n   種類: 手順の抜け\n2. テスト\n   防ぎ方: テスト #142\n3. 補足（任意）\n" +
    fields + "\n## 確かめたこと\n" + fields;
  const errors = checkFindings(body);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^3 行目.*防ぎ方/);
  assert.match(errors[1], /^5 行目.*種類/);
  assert.deepEqual(checkFindings(request + "- 本文\r\n  - **種類：** 境界の漏れ\r\n  - 防ぎ方：構造 #131\r\n- 提案（任意）"), []);
});

test("種類の一覧、説明、理由、Issue 番号を指摘ごとに確かめる", () => {
  const { kinds } = JSON.parse(readFileSync(new URL("../config/review-kinds.json", import.meta.url), "utf8"));
  for (const kind of [...kinds, "その他（表示の乱れ）"]) {
    for (const method of ["構造", "型", "検査", "テスト", "文章", "仕組みにしない（都度判断が必要）"]) {
      assert.deepEqual(checkFindings(request + `1. 本文\n種類: ${kind}\n防ぎ方: ${method} #142`), []);
    }
  }
  for (const kind of ["", "未分類", "その他", "その他（ ）"]) {
    assert.equal(checkFindings(request + `- 本文\n種類: ${kind}\n防ぎ方: 型 #1`).length, 1);
  }
  for (const method of ["", "検査", "検査 #0", "仕組みにしない #1", "仕組みにしない（ ） #1", "未定 #1"]) {
    assert.equal(checkFindings(request + `- 本文\n種類: 手順の抜け\n防ぎ方: ${method}`).length, 1);
  }
  assert.match(guidance, /その他（説明）/);
  assert.match(guidance, /Issue 番号/);
});

test("返信のうち管理者の指摘にだけ見逃した理由が必要で、スレッドの相手を優先する", () => {
  const manager = `${reply}管理者の指摘\n${fields}`;
  assert.match(checkFindings(manager)[0], /見逃した理由/);
  assert.match(checkFindings(manager + "\n見逃した理由:  ")[0], /見逃した理由/);
  assert.deepEqual(checkFindings(manager + "\n見逃した理由: 本文の区分を確認しなかった"), []);
  assert.deepEqual(checkFindings(`${reply}自動レビュー\n${fields}`), []);
  assert.match(checkFindings(`${reply}自動レビュー\n${fields}`, "manager")[0], /見逃した理由/);
  assert.equal(checkFindings(reply).length, 1);
  assert.match(checkFindings(`${reply}\n管理者からの指摘\n${fields}`)[0], /見逃した理由/);
  const mixed = `${reply}\n1. 管理者の指摘\n${fields}\n見逃した理由: 確認が足りなかった\n2. 自動レビュー\n採らない: 再現しない`;
  assert.deepEqual(checkFindings(mixed), []);
});

test("自動レビューの指摘だけを理由つきで採らないことができる", () => {
  const declined = "採らない: 既存のテストで同じ条件を確かめている";
  assert.deepEqual(checkFindings(`${reply}自動レビュー\n${declined}`), []);
  assert.deepEqual(checkFindings(reply + declined, "agent"), []);
  assert.deepEqual(checkFindings(`${reply}\n${declined}`, "agent"), []);
  assert.equal(checkFindings(`${reply}自動レビュー\n採らない:  `).length, 1);
  assert.equal(checkFindings(`${reply}\n${declined}`, "manager").length, 1);
  assert.equal(checkFindings(request + "1. 本文\n" + declined).length, 1);
  assert.equal(checkFindings(`${reply}自動レビュー\n1. 本文\n${declined}\n2. 実装`).length, 1);
});

test("署名のない本文を対象にせず、引用やコード例やコメントの欄を数えない", () => {
  assert.deepEqual(checkFindings("説明\n" + request + "- 本文"), []);
  for (const example of ["> 種類: 手順の抜け\n> 防ぎ方: 型 #1", `~~~md\n${fields}\n~~~`, `<!--\n${fields}\n-->`]) {
    assert.equal(checkFindings(request + "- 本文\n" + example).length, 1);
  }
});
