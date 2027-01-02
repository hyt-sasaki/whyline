import assert from "node:assert/strict";
import { test } from "node:test";
import { query } from "./query.ts";
import { ledger, makeRepo } from "../test-support/run.ts";

const need = "店員が、在庫の数を電話で聞かれて困る";
const usage = [{ text: "店員がスマホで見る", source: "#1", confirmed: true }, { text: "店は 1 つ", source: "#2" }];
const direction = [{ text: "増える：店の数", source: "#3" }];

const goal = (id: string, status: string, fields: object) =>
  `nodes: "${id}": ${JSON.stringify({ kind: "Goal", title: "g", status, metric: "m", budget: "b", ...fields })}`;
const planned = { after: ["GOAL-0001"], entry: "e" };

test("query roadmap は、始められる GOAL などの一覧の前に、進み具合に合わせた開発の前提を GOAL ごとに出す", () => {
  const all = { need, usage, direction };
  const repo = makeRepo({
    "ledger/goals.cue": ledger(
      // ID の順に並ぶことを見るため、逆の順に書く。
      goal("GOAL-0008", "dropped", all),
      goal("GOAL-0007", "planned", { ...planned, need, usage }),
      goal("GOAL-0006", "planned", { ...planned, ...all }),
      goal("GOAL-0005", "done", { need, direction }),
      goal("GOAL-0004", "done", all),
      goal("GOAL-0003", "active", {}),
      goal("GOAL-0002", "active", { need }),
      goal("GOAL-0001", "active", all),
      goal("GOAL-0009", "planned", { after: ["GOAL-0004"], entry: "e" }),
    ),
  });

  const run = query(repo, "roadmap");

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.lines.map((line) => JSON.parse(line) as unknown), [
    { next: "context", id: "GOAL-0001", need, usage, direction },
    { next: "context", id: "GOAL-0002", need },
    { next: "context", id: "GOAL-0004", usage },
    { next: "context", id: "GOAL-0006", direction },
    { next: "start", id: "GOAL-0009" },
  ]);
});
