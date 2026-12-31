package ledger

// active がなく、先行がすべて done で見送りなしの 0003 と見送りが superseded の 0006 が違反。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001", "GOAL-0002"], entry: "e"}
nodes: "GOAL-0004": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001", "GOAL-0003"], entry: "e"}
nodes: "GOAL-0005": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-0001"}
nodes: "DEC-0001":  {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}
nodes: "GOAL-0006": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-0002"}
nodes: "DEC-0002":  {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
