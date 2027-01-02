package ledger

// 指す決定がない（REQ-0001）、要件だけに決定がある（SPEC-0002）、指すのが置き換え済みの決定だけ（REQ-0003）。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "active", metric: "m", budget: "b"}
nodes: "REQ-0001": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "REQ-0002": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "SPEC-0002": {kind: "Spec", goal: "GOAL-0001", statement: "s", verify: "manual", serves: ["REQ-0002"]}
nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "manual"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["REQ-0002"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w", depends_on: ["REQ-0003"]}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0003"]}
