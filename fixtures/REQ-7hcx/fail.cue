package ledger

// 完了条件を満たさない done の GOAL-0001〜0005 が違反。
// 0001：done_when の REQ に実装待ちの印がある。0002：manual の REQ が confirmed にない。0003：done_when がない。
// 0004：done_when の REQ につながる SPEC に実装待ちの印がある。0005：どの REQ にもつながらない未決の SPEC が残る。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0001"]}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0002"]}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "GOAL-0004": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0004"]}
nodes: "GOAL-0005": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b", done_when: ["REQ-0005"]}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "rule"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0002", statement: "s", verify: "manual"}
pending: "REQ-0001": true
nodes: "REQ-0004": {kind: "Req", goal: "GOAL-0004", statement: "s", verify: "rule"}
nodes: "REQ-0005": {kind: "Req", goal: "GOAL-0005", statement: "s", verify: "rule"}
nodes: "SPEC-0001": {kind: "Spec", goal: "GOAL-0004", statement: "s", verify: "rule", serves: ["REQ-0004"]}
nodes: "SPEC-0002": {kind: "Spec", goal: "GOAL-0005", statement: "s", verify: "rule", mark: "undecided", issue: 1}
pending: "SPEC-0001": true
