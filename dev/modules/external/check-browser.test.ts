import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
  const env = { CHECK_IN_CI: "true" };
  assert.deepEqual(browserOptions(1001, env), { executablePath: undefined, channel: "chrome", chromiumSandbox: true, timeout: 15_000 });
  assert.equal(await cannotOpenPage(1001, { ...env, EXPLAINER_CHROMIUM: "/nonexistent/chromium" }), undefined);
});

test("手元では、ブラウザーがないときと root のときに、画面の検査を動かせない理由を返す", async () => {
  assert.match(await cannotOpenPage(1000, { EXPLAINER_CHROMIUM: "/nonexistent/chromium" }) ?? "", /nonexistent/);
  assert.match(await cannotOpenPage(0, {}) ?? "", /^root では/);
});

test("check:dev-tools は、CI で動いていることをテストに渡す", () => {
  const mise = readFileSync(new URL("../../../mise.toml", import.meta.url), "utf8");
  const [, environment] = /^\[tasks\."check:dev-tools"\]\n(?:description|#).*\n(?:#.*\n)*run = "(.*?)\{\{/m.exec(mise) ?? assert.fail("mise.toml に check:dev-tools がありません");
  const pass = (ci: string) => execFileSync("sh", ["-c", `${environment} "${process.execPath}" -p process.env.CHECK_IN_CI`], { encoding: "utf8", env: { ...process.env, CI: ci } });
  assert.equal(pass("true"), "true\n");
  assert.equal(pass(""), "\n");
});
