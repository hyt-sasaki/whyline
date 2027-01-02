package ledger

// 仮の決定に、見直す条件がない（DEC-0001）、空（DEC-0002）、空白だけ（DEC-0003）。
nodes: "DEC-0001": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w"}
nodes: "DEC-0002": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", revisit_if: ""}
nodes: "DEC-0003": {kind: "Decision", title: "d", status: "provisional", reversibility: "easy", why: "w", revisit_if: " 　"}
