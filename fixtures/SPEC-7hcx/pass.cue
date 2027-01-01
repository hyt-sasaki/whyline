package ledger

// 完了条件を満たした done と active、dropped は違反にしない。つながる SPEC が確かめてあるか自由なら満たす。
// active のあいだは、未決の SPEC が残っていてもよい。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0001", "REQ-0002"], confirmed: ["REQ-0002", "SPEC-0001"]}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b", done_when: ["REQ-0003"]}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "dropped", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "test"}
nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual", serves: ["REQ-0001"]}
nodes: "SPEC-0002": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual", serves: ["REQ-0001"], mark: "may"}
nodes: "SPEC-0003": {kind: "Spec", goal: "GOAL-0002", statement: "s", verify: "test", mark: "undecided", issue: 1}
