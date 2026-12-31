package ledger

// CHAR-0001 は決定がない。CHAR-0002 の決定には見直す条件がない。CHAR-0003 の決定は置き換え済み。
// CHAR-0004 は、条件のある決定から別の決定を挟んで指されるだけ。CHAR-0005 は違反にしない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "CHAR-0001": {kind: "Characteristic", name: "n1", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "CHAR-0002": {kind: "Characteristic", name: "n2", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "CHAR-0003": {kind: "Characteristic", name: "n3", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "CHAR-0004": {kind: "Characteristic", name: "n4", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "CHAR-0005": {kind: "Characteristic", name: "n5", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["CHAR-0002"]}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w", revisit_if: "r", depends_on: ["CHAR-0003"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["CHAR-0004"]}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", revisit_if: "r", depends_on: ["DEC-0003"]}
nodes: "DEC-0005": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", revisit_if: "r", depends_on: ["CHAR-0005"]}
