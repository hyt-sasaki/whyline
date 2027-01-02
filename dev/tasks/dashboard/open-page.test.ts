import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cannotOpenPage } from "./open-page.ts";

test("ブラウザーがないとき、手元では画面の検査を動かせない理由を返し、CI では検査を飛ばさない", async t => {
  const { EXPLAINER_CHROMIUM: path, EXPLAINER_ALLOW_UNSANDBOXED: allowed } = process.env;
  t.after(() => {
    for (const [name, value] of Object.entries({ EXPLAINER_CHROMIUM: path, EXPLAINER_ALLOW_UNSANDBOXED: allowed })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, { EXPLAINER_CHROMIUM: "/nonexistent/chromium", EXPLAINER_ALLOW_UNSANDBOXED: "1" });
  assert.match(await cannotOpenPage("") ?? "", /起動できません.*nonexistent/);
  assert.equal(await cannotOpenPage("true"), undefined);
});

test("check:dev-tools は、CI で動いていることをテストに渡す", () => {
  const mise = readFileSync(new URL("../../../mise.toml", import.meta.url), "utf8");
  const [, environment] = /^\[tasks\."check:dev-tools"\]\n(?:description|#).*\n(?:#.*\n)*run = "(.*?)\{\{/m.exec(mise) ?? assert.fail("mise.toml に check:dev-tools がありません");
  const pass = (ci: string) => execFileSync("sh", ["-c", `${environment} "${process.execPath}" -p process.env.CHECK_IN_CI`], { encoding: "utf8", env: { ...process.env, CI: ci } });
  assert.equal(pass("true"), "true\n");
  assert.equal(pass(""), "\n");
});
