package ledger

nodes: "GOAL-9bj3": {
	kind:   "Goal"
	title:  "定義ファイルと検査で開発を進められる"
	status: "active"
	metric: "この GOAL の REQ がすべて合格し、空のリポジトリで立ち上げから最初の変更までを 3 つのレビューの区分すべてで流せて、不整合の週次件数が出る"
	budget: "3 週間と L1 の実行スクリプト 300 行"
	due:    "2026-12-27"
}

nodes: "GOAL-m483": {
	kind:   "Goal"
	title:  "状態遷移を宣言して検査できる"
	status: "planned"
	metric: "この GOAL の REQ がすべて合格し、小さな新規アプリ 1 つで状態遷移のあるモジュールを 1 つ作れた"
	budget: "入口で決める"
	after:  ["GOAL-9bj3"]
	entry:  "GOAL-9bj3 が done。製品側の .ts を import できることを実測した"
}

nodes: "GOAL-1vh3": {
	kind:   "Goal"
	title:  "モジュールごとのコードの劣化を定期的に見直せる"
	status: "planned"
	metric: "REQ 11 件が合格し、レビューを 1 回、Issue を閉じる所まで回した"
	budget: "入口で決める"
	after:  ["GOAL-m483"]
	entry:  "GOAL-m483 が done。新規アプリのマージが 20 件たまった"
}

nodes: "GOAL-ajzv": {
	kind:   "Goal"
	title:  "用語のずれと、仕組みに結び付かない教訓を検査できる"
	status: "planned"
	metric: "REQ 11 件が合格し、閉じた inconsistency の Issue がすべて ID を持つ"
	budget: "入口で決める"
	after:  ["GOAL-9bj3"]
	entry:  "GOAL-9bj3 が done。inconsistency の Issue が 5 件たまった、または用語のずれを 1 件見つけた"
}

nodes: "GOAL-wcvg": {
	kind:   "Goal"
	title:  "既存のコードに導入できる"
	status: "planned"
	metric: "この GOAL の REQ がすべて合格し、decision-harness で新しい違反だけが止まる"
	budget: "入口で決める"
	after:  ["GOAL-m483", "GOAL-1vh3"]
	entry:  "GOAL-1vh3 が done"
}

nodes: "GOAL-hnsk": {
	kind:   "Goal"
	title:  "必要な所だけ検査を増やせる"
	status: "planned"
	metric: "始めた項目の REQ が合格する。始めていない項目は planned のまま残る"
	budget: "入口で決める"
	after:  ["GOAL-9bj3"]
	entry:  "次の条件のどれか 1 つが満たされた。満たした条件の REQ から作る。REQ-ne7m：性質かモデルで確かめたい REQ が 1 件出た。REQ-nq55：並行や順序の誤りが inconsistency に 2 件出た。REQ-p048：テストが通るのに漏れた不整合が 2 件出た。REQ-qk5y：エージェントがテストに合わせ込んだ実装を 1 件見つけた。REQ-qqvf：クエリで、種類の階層を辿る必要が出た。REQ-qw61：モジュールどうしの連携が 3 か所を超えた。REQ-qyk0：複数のエージェントを並行で動かし始めた。REQ-rym2：レビューを 3 回終えた"
}

nodes: "GOAL-4k7m": {
	kind:        "Goal"
	title:       "エージェント試行の受け入れ検査"
	status:      "dropped"
	metric:      "試行タスクの合格率を記録できる"
	budget:      "2 週間"
	after:       ["GOAL-9bj3"]
	entry:       "GOAL-9bj3 の検査が main で安定して通る"
	deferred_by: "DEC-jgwv"
}
