import assert from "node:assert/strict";
import { test } from "node:test";
import { browserOptions, cannotOpenPage } from "./check-browser.ts";

test("root は明示的な許可があるときだけサンドボックスなしで検査できる", () => {
  for (const value of [undefined, "", "0", "true", "1 "]) {
    assert.throws(() => browserOptions(0, { EXPLAINER_ALLOW_UNSANDBOXED: value }), /EXPLAINER_ALLOW_UNSANDBOXED=1/);
  }
  assert.deepEqual(browserOptions(0, { EXPLAINER_CHROMIUM: "/opt/chromium", EXPLAINER_ALLOW_UNSANDBOXED: "1" }),
    { executablePath: "/opt/chromium", channel: undefined, chromiumSandbox: false, timeout: 15_000 });
});

test("非 root と uid を取得できない環境では明示的な許可があってもサンドボックスを使う", () => {
  for (const uid of [1000, undefined]) {
    assert.equal(browserOptions(uid, {}).chromiumSandbox, true);
    assert.equal(browserOptions(uid, { EXPLAINER_ALLOW_UNSANDBOXED: "1" }).chromiumSandbox, true);
  }
});

test("CI では、入っている Google Chrome をサンドボックスの中で使い、起動できなくても検査を飛ばさない", async () => {
  const env = { CI: "true" };
  assert.deepEqual(browserOptions(1001, env), { executablePath: undefined, channel: "chrome", chromiumSandbox: true, timeout: 15_000 });
  assert.equal(await cannotOpenPage(1001, { ...env, EXPLAINER_CHROMIUM: "/nonexistent/chromium" }), undefined);
});

test("手元では、ブラウザーがないときと root のときに、画面の検査を動かせない理由を返す", async () => {
  assert.match(await cannotOpenPage(1000, { EXPLAINER_CHROMIUM: "/nonexistent/chromium" }) ?? "", /nonexistent/);
  assert.match(await cannotOpenPage(0, {}) ?? "", /^root では/);
});
