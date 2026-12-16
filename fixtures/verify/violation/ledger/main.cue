package ledger

// REQ-0001 points to a Goal that does not exist.
nodes: "SPEC-0001": {kind: "Spec", title: "s", reqs: ["REQ-0001"]}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "manual"}
