// SPEC-80xn: the workflow that `whyline init` places only reads, runs on pull_request alone, and pins every action.
// One test on purpose: while SPEC-80xn is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { whyline } from "./route.ts";
import { makeRepo } from "./run.ts";
import { checkWorkflow } from "./workflow.ts";

test("置かれた check.yml は、読み取りだけの権限で、固定した action と npm ci のあとに検査を動かす", async () => {
  const dir = makeRepo({ "README.md": "# product\n" });
  assert.equal((await whyline(dir, "init")).status, 0);
  const { workflow, job, steps } = checkWorkflow(dir);

  // Every pull request, with no branch or path left out.
  assert.deepEqual(workflow.on === "pull_request" ? { pull_request: null } : workflow.on, { pull_request: null });
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.deepEqual(job.permissions ?? workflow.permissions, { contents: "read" });

  const actions = steps.flatMap(({ uses }) => uses ?? []);
  for (const uses of actions) assert.match(uses, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, "pin the action to a full commit SHA");
  const checkout = steps.find(({ uses }) => uses?.startsWith("actions/checkout@"));
  assert.equal(checkout?.with?.["fetch-depth"], 0, "whyline compares with the base, so the whole history is needed");

  // A failed check must fail the job, and must stop the later steps.
  for (const place of [job, ...steps]) {
    assert.deepEqual(["if", "continue-on-error"].filter((key) => key in place), [], JSON.stringify(place));
  }
  const at = (command: RegExp) => steps.findIndex(({ run }) => run !== undefined && command.test(run));
  const order = [steps.indexOf(checkout!), at(/^npm ci$/m), at(/^mise run check$/m), at(/whyline route --text/)];
  assert.ok(order.every((index, i) => index >= 0 && (i === 0 || index > order[i - 1])),
    `check out, npm ci, mise run check and whyline route --text should be separate steps in this order: ${order.join(", ")}`);
});
