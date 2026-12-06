package ledger

nodes: "SPEC-1d8w": {
	kind:  "Spec"
	title: "台帳の検査"
	reqs: ["REQ-2q76"]
}

nodes: "REQ-2q76": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "すべての Task は Spec と Req を経由して Goal に届く"
	verify:    "rule"
}
