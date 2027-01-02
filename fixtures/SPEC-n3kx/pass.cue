package ledger

// 見直す条件のある仮の決定。合意した決定と置き換え済みの決定には要らない。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", revisit_if: "5 件たまったとき"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0003"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
