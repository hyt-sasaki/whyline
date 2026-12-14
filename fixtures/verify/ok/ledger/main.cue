package ledger

nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "SPEC-0001": {kind: "Spec", title: "s", reqs: ["REQ-0001"]}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
