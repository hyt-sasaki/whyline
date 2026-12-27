package ledger

// 確かめ方が test か rule の REQ は、planned の GOAL にしかない（テストも規則もまだ要らない）。
// active の GOAL の REQ は確かめ方が manual。規則の判定にファイル名からの辺は要らない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g2", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "test"}
nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "rule"}
nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001", "REQ-0002", "REQ-0003"]}
