package ledger

// 置き換え済みへの直接・間接の依存と、別の未合意への依存。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0002"]}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w"}
nodes: "DEC-0005": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", depends_on: ["DEC-0004"]}
