package ledger

// 2件の循環と自己循環。循環へ入るだけの決定は対象外。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0002"]}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0003"]}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
