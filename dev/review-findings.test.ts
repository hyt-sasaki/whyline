import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkFindings, guidance } from "./review-findings.ts";

const review = "検査の担当のレビュー";
const reply = "検査の担当：";
const fields = "種類: 手順の抜け\n防ぎ方: 文章 #142";
const request = review + "\n- 要修正: 本文\n";

// 固定形式より前の抜粋と、実際に修正を求めた項目だけを新形式に写した例を分ける。
for (const [pr, title, item] of [
  [91, "直してほしいのは 1 の本文だけ。2〜4 は任意。", "**1. 本文：外から見える振る舞いの分け方（要修正）**"],
  [115, "## 直してほしいこと（1 件）", "1. **使いにくさ：`explainer` が載っていない。**"],
  [119, "## 使いにくさ（直してほしい）", "1. **root で動く環境では検査が起動しません。**"],
  [129, "## 直してほしいこと（1 件）", "1. **使いにくさ：AGENTS.md から、Artifacts に何を書くかが消えた。**"],
] as const) {
  test(`#${pr} の抜粋は対象外。修正要求を明示した項目には種類と防ぎ方が必要`, () => {
    const original = `${review}\n${title}\n${item}`;
    const marked = `${review}\n${title}\n- 要修正: ${item}`;
    assert.deepEqual(checkFindings(original), []);
    assert.deepEqual(checkFindings(marked), ["3 行目の指摘: 種類・防ぎ方を確認してください。"]);
    assert.deepEqual(checkFindings(marked + "\n  種類: 手順の抜け\n  防ぎ方: 文章 #142"), []);
  });
}

test("#125 の修正要求なしと次の Issue の候補は対象外", () => {
  const body = `${review}（head 122534e）\n\n結論：マージしてよいと考えます。直してほしい点はありません。\n\n## 次の Issue の候補（このPRでは直さなくてよい）`;
  assert.deepEqual(checkFindings(body), []);
});

test("見出し・同義語・任意の説明から推測せず、行頭の「- 要修正:」だけで決める", () => {
  const old = [
    review + "：直してほしい点が 1 件あります", "## 直してほしいこと", "1. 説明", "### 本文（要修正）",
    "- 直してほしい: 説明", "- 要修正：全角", "要修正: 説明", "例は - 要修正: 説明", "- 提案（任意）",
  ].join("\n");
  assert.deepEqual(checkFindings(old), []);
  assert.match(checkFindings(review + "\n## 提案（任意）\n- 要修正: タイトルは任意。")[0], /^3 行目/);
  assert.match(guidance, /- 要修正:/);
});

test("項目直下の欄だけを数え、次の指摘・別の箇条・見出しの欄を流用しない", () => {
  const two = request + "  種類: 手順の抜け\n- 要修正: テスト\n  防ぎ方: テスト #142";
  const errors = checkFindings(two);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^2 行目.*防ぎ方/);
  assert.match(errors[1], /^4 行目.*種類/);
  for (const boundary of ["- 補足", "## 提案", "別の説明", ""]) {
    assert.match(checkFindings(request + boundary + "\n" + fields)[0], /種類・防ぎ方/);
  }
  assert.deepEqual(checkFindings(request + fields + "\n- 要修正: テスト\n" + fields), []);
  assert.deepEqual(checkFindings(review + "\r\n- 要修正: 本文\r\n  - **種類：** 境界の漏れ\r\n  - 防ぎ方：構造 #131"), []);
  assert.match(checkFindings(request + fields + "\n種類: 手順の抜け")[0], /種類/);
});

test("署名のない指摘と引用・コード例・コメント内の項目や欄を数えず、行番号を保つ", () => {
  assert.deepEqual(checkFindings("説明\n" + request), []);
  for (const example of [
    "> - 要修正: 例\n> 種類: 手順の抜け\n> 防ぎ方: 型 #1",
    "````md\n- 要修正: 例\n```\n" + fields + "\n````",
    "~~~\n- 要修正: 例\n" + fields + "\n~~~",
    "    - 要修正: 例\n    種類: 手順の抜け\n    防ぎ方: 型 #1",
    "<!--\n- 要修正: 例\n" + fields + "\n-->",
  ]) {
    assert.deepEqual(checkFindings(review + "\n" + example), []);
    assert.deepEqual(checkFindings(request + example), ["2 行目の指摘: 種類・防ぎ方を確認してください。"]);
  }
  assert.match(checkFindings(review + "\n<!--\n補足\n-->\n- 要修正: 本文")[0], /^5 行目/);
});

test("種類の一覧、説明、理由、Issue 番号を指摘ごとに確かめる", () => {
  const { kinds } = JSON.parse(readFileSync(new URL("../config/review-kinds.json", import.meta.url), "utf8"));
  for (const kind of [...kinds, "その他（表示の乱れ）"]) {
    for (const method of ["構造", "型", "検査", "テスト", "文章", "仕組みにしない（都度判断が必要）"]) {
      assert.deepEqual(checkFindings(request + `種類: ${kind}\n防ぎ方: ${method} #142`), []);
    }
  }
  for (const kind of ["", "未分類", "その他", "その他（ ）"]) {
    assert.equal(checkFindings(request + `種類: ${kind}\n防ぎ方: 型 #1`).length, 1);
  }
  for (const method of ["", "検査", "検査 #0", "仕組みにしない #1", "仕組みにしない（ ） #1", "未定 #1"]) {
    assert.equal(checkFindings(request + `種類: 手順の抜け\n防ぎ方: ${method}`).length, 1);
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
});

test("複数の指摘への返信では、採らない理由や見逃した理由を別の項目に使わない", () => {
  const mixed = `${reply}\n- 要修正: 管理者の指摘\n${fields}\n見逃した理由: 確認が足りなかった\n- 要修正: 自動レビュー\n採らない: 再現しない`;
  assert.deepEqual(checkFindings(mixed), []);
  assert.match(checkFindings(mixed + "\n- 要修正: 管理者の指摘\n" + fields)[0], /^8 行目.*見逃した理由/);
  assert.match(checkFindings(mixed + "\n- 要修正: 自動レビュー")[0], /^8 行目.*種類・防ぎ方/);
  assert.match(checkFindings(mixed, "manager")[0], /^6 行目.*見逃した理由/);
});

test("自動レビューの指摘だけを理由つきで採らないことができる", () => {
  const declined = "採らない: 既存のテストで同じ条件を確かめている";
  assert.deepEqual(checkFindings(`${reply}自動レビュー\n${declined}`), []);
  assert.deepEqual(checkFindings(reply + declined, "agent"), []);
  assert.deepEqual(checkFindings(`${reply}\n${declined}`, "agent"), []);
  assert.equal(checkFindings(`${reply}自動レビュー\n採らない:  `).length, 1);
  assert.equal(checkFindings(`${reply}\n${declined}`, "manager").length, 1);
  assert.equal(checkFindings(request + declined).length, 1);
  assert.equal(checkFindings(`${reply}自動レビュー\n- 要修正: 本文\n${declined}\n- 要修正: 実装`).length, 1);
});
