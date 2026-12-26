import assert from "node:assert/strict";
import { test } from "node:test";
import { browserOptions } from "./check-browser.ts";

test("root は明示的な許可があるときだけサンドボックスなしで検査できる", () => {
  for (const value of [undefined, "", "0", "true", "1 "]) {
    assert.throws(() => browserOptions(0, { EXPLAINER_ALLOW_UNSANDBOXED: value }), /EXPLAINER_ALLOW_UNSANDBOXED=1/);
  }
  assert.deepEqual(browserOptions(0, { EXPLAINER_CHROMIUM: "/opt/chromium", EXPLAINER_ALLOW_UNSANDBOXED: "1" }),
    { executablePath: "/opt/chromium", chromiumSandbox: false, timeout: 15_000 });
});

test("非 root と uid を取得できない環境では明示的な許可があってもサンドボックスを使う", () => {
  for (const uid of [1000, undefined]) {
    assert.equal(browserOptions(uid, {}).chromiumSandbox, true);
    assert.equal(browserOptions(uid, { EXPLAINER_ALLOW_UNSANDBOXED: "1" }).chromiumSandbox, true);
  }
});
