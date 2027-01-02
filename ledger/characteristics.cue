package ledger

nodes: "CHAR-98yf": {
	kind:       "Characteristic"
	name:       "性能効率性"
	scenario:   "週次の点検で main の mise run check の時間を測る → 60 秒を超えていたら、短くする作業を Issue にする"
	importance: "high"
	difficulty: "high"
	status:     "top"
	rank:       1
	concerns:   ["GOAL-9bj3"]
	checked_by: ["SPEC-3xr7", "REQ-x7kd"]
}

nodes: "CHAR-anf3": {
	kind:       "Characteristic"
	name:       "相互作用能力"
	scenario:   "エージェントが違反の出力を受け取る → 出力の直し方だけを読んで直せる"
	importance: "high"
	difficulty: "high"
	status:     "top"
	rank:       2
	concerns:   ["GOAL-9bj3"]
	checked_by: ["SPEC-fk92", "VIEW-e6xz", "VIEW-p9xt"]
}

nodes: "CHAR-2dda": {
	kind:       "Characteristic"
	name:       "保守性"
	scenario:   "規則を 1 つ足す → 入口と check・guard のツール本体を合計 300 行以内に保ち、上限のない部分も含めて src/ の行数を週次の点検で場所ごとに比べる"
	importance: "medium"
	difficulty: "high"
	status:     "top"
	rank:       3
	concerns:   ["GOAL-9bj3"]
	checked_by: ["SPEC-tbfe", "VIEW-8q3d", "VIEW-p4k7"]
}

nodes: "CHAR-8a53": {
	kind:       "Characteristic"
	name:       "機能適合性"
	scenario:   "違反のある定義ファイルを検査する → 対応する規則がその違反を出し、違反のない例は通す"
	importance: "high"
	difficulty: "medium"
	status:     "guarded"
	concerns:   ["GOAL-9bj3"]
	checked_by: ["REQ-wfs3", "REQ-nwaz"]
}

nodes: "CHAR-k56m": {
	kind:       "Characteristic"
	name:       "信頼性"
	scenario:   "検査そのものができない → 合格にせず、評価できないと返す"
	importance: "high"
	difficulty: "medium"
	status:     "guarded"
	concerns:   ["GOAL-9bj3"]
	checked_by: ["SPEC-zdez"]
}

nodes: "CHAR-5khr": {
	kind:       "Characteristic"
	name:       "セキュリティ"
	scenario:   "ツールやエージェントが許されていない操作をしようとする → 実行の前に止まる"
	importance: "medium"
	difficulty: "medium"
	status:     "guarded"
	concerns:   ["GOAL-9bj3"]
	checked_by: ["REQ-ndrt", "SPEC-avk3", "SPEC-hq6t"]
}

nodes: "CHAR-35mc": {
	kind:       "Characteristic"
	name:       "互換性"
	scenario:   "別のリポジトリに版を固定して入れる → whyline check が動く"
	importance: "low"
	difficulty: "low"
	status:     "guarded"
	concerns:   ["GOAL-9bj3"]
	checked_by: ["REQ-amv5"]
}

nodes: "CHAR-a227": {
	kind:       "Characteristic"
	name:       "段階的な導入"
	scenario:   "検査を強めたい所が出る → 必要な項目だけを選んで足せる"
	importance: "low"
	difficulty: "medium"
	status:     "guarded"
	concerns:   ["GOAL-hnsk"]
	checked_by: ["REQ-ne7m", "REQ-nq55", "REQ-p048", "REQ-qk5y", "REQ-qqvf", "REQ-qw61", "REQ-qyk0", "REQ-rym2"]
}

nodes: "CHAR-1kpy": {
	kind:       "Characteristic"
	name:       "柔軟性"
	scenario:   "違反の残る既存のコードに導入する → 新しい違反だけが止まる"
	importance: "medium"
	difficulty: "high"
	status:     "given_up"
	concerns:   ["GOAL-wcvg"]
	checked_by: ["REQ-kdzf", "REQ-kjyt"]
}
