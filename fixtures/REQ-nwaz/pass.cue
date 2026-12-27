package ledger

// どの参照も定義ファイルにある ID を指している。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g2", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}
nodes: "GROUP-0001": {kind: "Group", title: "s", reqs: ["REQ-0001"]}
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d2", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
