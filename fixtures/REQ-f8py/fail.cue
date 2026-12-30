package ledger

// active の GOAL に確かめ方が test の REQ-0001、done の GOAL に rule の REQ-0002 があり、
// SPEC-0001 も active の GOAL で確かめ方が test。
// どれにも受け入れテストも規則ファイルもない。
verify_methods: ["test", "manual", "rule"]
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g2", status: "done", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "rule"}
nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "test"}
nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001", "REQ-0002", "SPEC-0001"]}
