package ledger

// 諦めた CHAR-0001 には見直す条件のある決定がある。条件のない決定が混ざってもよい。top と guarded には要らない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "CHAR-0001": {kind: "Characteristic", name: "n1", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
nodes: "CHAR-0002": {kind: "Characteristic", name: "n2", scenario: "s", importance: "high", difficulty: "high", status: "top", rank: 1, checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0003": {kind: "Characteristic", name: "n3", scenario: "s", importance: "high", difficulty: "high", status: "guarded", checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", revisit_if: "r", depends_on: ["CHAR-0001"]}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["CHAR-0001"]}
