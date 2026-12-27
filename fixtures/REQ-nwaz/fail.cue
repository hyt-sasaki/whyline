package ledger

// REQ-0001 の goal と DEC-0002 の depends_on が、定義ファイルにない ID を指している。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-zzzz", statement: "s", verify: "rule"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}
nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0002"]}
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d2", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-zzzz"]}
