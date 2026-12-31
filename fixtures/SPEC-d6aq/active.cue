package ledger

// 先行が完了した GOAL でも、別に active の GOAL があれば違反にしない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}
