package ledger

nodes: "DEC-7h2q": {
	kind:          "Decision"
	title:         "終了コード 2 は一覧を REQ-fk92、条件を REQ-zdez が持つ"
	status:        "agreed"
	reversibility: "easy"
	why:           "終了コード 2 の番号と条件が REQ-fk92 と REQ-zdez の両方に書かれ、受け入れテストも両方にあった。AGENTS.md の「REQ の書き方」に沿い、終了コードの一覧と出力の形は同じ理由（CLI の出力の約束）で変わるので fk92 にまとめ、2 になる条件は zdez に任せる。テストの持ち主をはっきりさせるための書き換えで、振る舞いは変えない。"
	depends_on: ["REQ-fk92", "REQ-zdez"]
}
