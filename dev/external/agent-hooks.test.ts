import assert from "node:assert/strict";
import { test } from "node:test";
import { hookAnswer } from "./agent-hooks.ts";

test("フックの答えは、知らない項目も残して返し、文字列でない項目や形の違いがあれば、答えを示して止まる", () => {
  const answer = { hookSpecificOutput: { hookEventName: "PreToolUse", added: 1 }, decision: "block" };
  assert.deepEqual(hookAnswer(JSON.stringify(answer)), answer);
  for (const wrong of ["null", "{}", '{"hookSpecificOutput":null}', '{"hookSpecificOutput":"x"}', '{"hookSpecificOutput":{"additionalContext":1}}']) {
    assert.throws(() => hookAnswer(wrong), { message: `フックの答えの形が違います: ${wrong}` });
  }
});
