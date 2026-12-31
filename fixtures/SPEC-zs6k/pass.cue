package ledger

// 置き換えた決定には依存しない。未合意を起点にしない。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0002"]}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
