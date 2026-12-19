package ledger

// 置き換えは循環の判定に含めない。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w", supersedes: ["DEC-0003"]}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0002"]}
