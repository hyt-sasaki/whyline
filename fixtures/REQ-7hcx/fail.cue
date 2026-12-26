package ledger

// 完了条件を満たさない done の GOAL-0001〜0003 が違反。
// 0001：done_when の REQ に実装待ちの印がある。0002：manual の REQ が confirmed にない。0003：done_when がない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0001"]}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0002"]}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "manual"}
pending: "REQ-0001": true
