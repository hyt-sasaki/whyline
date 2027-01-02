package ledger

// 古い決定が agreed のまま（DEC-0002）、指す決定がない（DEC-0003）、同じ決定を depends_on でも指す（DEC-0005）。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "agreed", reversibility: "easy", why: "w", supersedes: ["DEC-0001"]}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0004": {kind: "Decision", title: "d", status: "superseded", reversibility: "easy", why: "w"}
nodes: "DEC-0005": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", supersedes: ["DEC-0004"], depends_on: ["DEC-0004"]}
