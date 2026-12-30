package ledger

// 確かめ方が test か rule の REQ は、planned の GOAL にしかない（テストも規則もまだ要らない）。
// active の GOAL の REQ は確かめ方が manual。規則の判定にファイル名からの辺は要らない。
// REQ-0004 は SPEC-0001 がつながっているので、テストは SPEC の側に付ける。SPEC-0002 は未決、SPEC-0003 は自由。
verify_methods: ["test", "manual", "rule"]
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g2", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "test"}
nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "rule"}
nodes: "REQ-0004": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}
nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual", serves: ["REQ-0004"]}
nodes: "SPEC-0002": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "test", mark: "undecided", issue: 1}
nodes: "SPEC-0003": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "rule", mark: "may"}
nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001", "REQ-0002", "REQ-0003", "REQ-0004", "SPEC-0002", "SPEC-0003"]}
