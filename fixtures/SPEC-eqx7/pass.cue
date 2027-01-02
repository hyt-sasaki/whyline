package ledger

// top の rank はどれも違う。rank のない guarded と given_up は数えない。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "CHAR-0001": {kind: "Characteristic", name: "n1", scenario: "s", importance: "high", difficulty: "high", status: "top", rank: 1, checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0002": {kind: "Characteristic", name: "n2", scenario: "s", importance: "high", difficulty: "high", status: "top", rank: 2, checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0003": {kind: "Characteristic", name: "n3", scenario: "s", importance: "high", difficulty: "high", status: "top", rank: 3, checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0004": {kind: "Characteristic", name: "n4", scenario: "s", importance: "high", difficulty: "high", status: "guarded", checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0005": {kind: "Characteristic", name: "n5", scenario: "s", importance: "high", difficulty: "high", status: "guarded", checked_by: ["REQ-0001"], concerns: ["GOAL-0001"]}
nodes: "CHAR-0006": {kind: "Characteristic", name: "n6", scenario: "s", importance: "high", difficulty: "high", status: "given_up", concerns: ["GOAL-0001"]}
