package ledger

// 置き換えを両方に書く。代わりのない DEC-0003 も、やめた理由の DEC-0004 が指す。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0003"], depends_on: ["DEC-0002"]}
