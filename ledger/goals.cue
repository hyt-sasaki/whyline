package ledger

nodes: "GOAL-9bj3": {
	kind:   "Goal"
	title:  "M1: 台帳と検査、3 層の骨組み"
	status: "active"
	metric: "mise run check が CI で緑"
	budget: "2 週間"
}

nodes: "GOAL-4k7m": {
	kind:   "Goal"
	title:  "M2: エージェント試行の受け入れ検査"
	status: "planned"
	metric: "試行タスクの合格率を記録できる"
	budget: "2 週間"
	after: ["GOAL-9bj3"]
	entry: "M1 の検査が main で安定して通る"
}
