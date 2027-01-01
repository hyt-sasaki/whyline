package ledger

// active がなく先行がすべて完了していても、agreed と provisional の見送りは有効。
nodes: "GOAL-0001": {kind: "Goal", title: "g", status: "done", metric: "m", budget: "b"}
nodes: "GOAL-0002": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-0001"}
nodes: "GOAL-0003": {kind: "Goal", title: "g", status: "planned", metric: "m", budget: "b", after: ["GOAL-0001"], entry: "e", deferred_by: "DEC-0002"}
nodes: "DEC-0001":  {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}
nodes: "DEC-0002":  {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w"}
