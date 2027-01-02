package ledger

// 要件も仕様も、置き換えていない決定が指す。仮の決定（provisional）でもよい。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual", serves: ["REQ-0001"]}
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["REQ-0001"]}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", depends_on: ["SPEC-0001"]}
