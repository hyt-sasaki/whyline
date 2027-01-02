// SPEC-c4wn: with no policy/, whyline check says on stderr that the project chose no command rules.
import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../test-support/run.ts";
import { product } from "./shell.ts";

test("policy/ がないときだけ、whyline check がコマンドのルールを選んでいないと知らせる", (t) => {
  const line = /^コマンドのルール（policy\/）：なし$/m;
  const none = check(product(t, {}));
  assert.equal(none.status, 0, none.stderr);
  assert.match(none.stderr, line);
  const chosen = check(product(t, { "deploy.rego": 'package policy\n\ndeny contains "x" if input.text == "deploy"\n' }));
  assert.equal(chosen.status, 0, chosen.stderr);
  assert.doesNotMatch(chosen.stderr, line);
});
