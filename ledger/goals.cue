package ledger

nodes: "GOAL-9bj3": {
	kind:      "Goal"
	title:     "定義ファイルと検査で開発を進められる"
	need:      "AI に実装を任せる個人の開発者が、作った理由とコードのつながりを追えず困る。食い違いを、全部読まずに見つけたい。"
	usage: [
		{text: "実装は AI がする。開発者はコードの行をほとんど読まず、PR ができるたびにマージを決める", source: "#641 と #644", confirmed: true},
		{text: "同じリポジトリを、別の端末、CI、クラウドの作業環境に複製して使い、複数の AI が同時に変える", source: "#441 と #644", confirmed: true},
		{text: "使う AI エージェントは Claude Code と Codex の両方。AI のツールと、コードを置くサービス（いまは GitHub）は、あとで替えることがある", source: "REQ-qprx と #644", confirmed: true},
		{text: "続けて使う人は、当面は whyline の管理者だけ", source: "docs/versioning.md の「1.0.0 を出す条件」", confirmed: true},
	]
	status:    "done"
	metric:    "この GOAL の REQ がすべて合格し、空のリポジトリで立ち上げから最初の変更までを 3 つのレビューの区分すべてで流せて、不整合の週次件数が出る"
	budget:    "5 週間と L1 の実行スクリプト 300 行"
	due:       "2027-01-09"
	done_when: ["REQ-gcs4", "REQ-mmw4", "REQ-s4mk", "REQ-nwaz", "REQ-f8py", "REQ-h2vc", "REQ-wfs3", "REQ-29tc", "REQ-w6k2", "REQ-w3ny", "REQ-kkd8", "REQ-2vgv", "REQ-8nye", "REQ-695g", "REQ-j9tf", "REQ-x7kd", "REQ-ndrt", "REQ-amv5", "REQ-vvf7", "REQ-mvyg", "REQ-csb2", "REQ-d5fk", "REQ-pap6", "REQ-w9qt", "REQ-tv22", "REQ-bt3z", "REQ-v7k2", "REQ-7rj7", "REQ-qprx", "REQ-m6vq"]
	confirmed: ["REQ-vvf7", "REQ-qprx", "REQ-amv5", "REQ-bt3z", "REQ-kkd8"]
}

nodes: "GOAL-d61y": {
	kind:      "Goal"
	title:     "ほかのリポジトリでも、人が判断を手放さずに AI に任せられる"
	need:      "AI に実装を任せる個人の開発者が、whyline を自分のほかのリポジトリに入れても、どこを読んで何を決めればよいかが分からず困る。なぜ変えたかと何が変わったかを見て、自分で決めたい。"
	status:    "active"
	metric:    "この GOAL の REQ がすべて合格し、whyline とは別のリポジトリにある小さな新規アプリ 1 つの開発を、人がマージを決めながら続けられた"
	budget:    "始めてから 4 週間たったら、続けるかを見直す"
	after:     ["GOAL-9bj3"]
	done_when: ["REQ-at3w", "REQ-6v0f", "REQ-t5kd", "REQ-v6hr", "REQ-bet8", "REQ-38cs", "REQ-cq9n"]
	confirmed: ["REQ-at3w"]
}

nodes: "GOAL-m483": {
	kind:   "Goal"
	title:  "状態遷移を宣言して検査できる"
	need:   "状態を持つ機能を AI に直させる開発者が、起きてはいけない遷移が入っても気づけず困る。許した遷移だけが起きると確かめたい。"
	direction: [
		{text: "増える：定義ファイルの種類と、グラフに載るもの（状態と遷移）", source: "GOAL-m483 の題名", confirmed: true},
		{text: "増やさない：利用者が書いたルールの実行", source: "#454", confirmed: true},
	]
	status: "planned"
	metric: "この GOAL の REQ がすべて合格し、小さな新規アプリ 1 つで状態遷移のあるモジュールを 1 つ作れた"
	budget: "入口で決める"
	after:  ["GOAL-d61y"]
	entry:  "GOAL-d61y が done。製品側の .ts を import できることを実測した"
	deferred_by: "DEC-d5nj"
}

nodes: "GOAL-1vh3": {
	kind:   "Goal"
	title:  "モジュールごとのコードの劣化を定期的に見直せる"
	need:   "AI が変更を重ねるコードの持ち主が、どこから崩れているか分からず困る。直す価値の高い所から手を付けたい。"
	status: "planned"
	metric: "REQ 11 件が合格し、レビューを 1 回、Issue を閉じる所まで回した"
	budget: "入口で決める"
	after:  ["GOAL-m483"]
	entry:  "GOAL-m483 が done。新規アプリのマージが 20 件たまった"
}

nodes: "GOAL-ajzv": {
	kind:   "Goal"
	title:  "用語のずれと、仕組みに結び付かない教訓を検査できる"
	need:   "同じことを違う言葉で書く AI と働く開発者が、読み違いと同じ失敗の繰り返しに困る。言葉のずれと、生かされていない教訓を見つけたい。"
	status: "planned"
	metric: "REQ 11 件が合格し、閉じた inconsistency の Issue がすべて ID を持つ"
	budget: "入口で決める"
	after:  ["GOAL-9bj3"]
	entry:  "GOAL-9bj3 が done。inconsistency の Issue が 5 件たまった、または用語のずれを 1 件見つけた"
	deferred_by: "DEC-d5nj"
}

nodes: "GOAL-wcvg": {
	kind:   "Goal"
	title:  "既存のコードに導入できる"
	need:   "すでに動くコードを持つ開発者が、入れた途端に昔の違反で全部止まり困る。新しい違反だけを止めて始めたい。"
	status: "planned"
	metric: "この GOAL の REQ がすべて合格し、decision-harness で新しい違反だけが止まる"
	budget: "入口で決める"
	after:  ["GOAL-m483", "GOAL-1vh3"]
	entry:  "GOAL-1vh3 が done"
}

nodes: "GOAL-hnsk": {
	kind:   "Goal"
	title:  "必要な所だけ検査を増やせる"
	need:   "検査を増やすほど遅くなって困る開発者が、実際に漏れが出た所にだけ、厚い検査を足したい。"
	status: "planned"
	metric: "始めた項目の REQ が合格する。始めていない項目は planned のまま残る"
	budget: "入口で決める"
	after:  ["GOAL-9bj3"]
	entry:  "次の条件のどれか 1 つが満たされた。満たした条件の REQ から作る。REQ-ne7m：性質かモデルで確かめたい REQ が 1 件出た。REQ-nq55：並行や順序の誤りが inconsistency に 2 件出た。REQ-p048：テストが通るのに漏れた不整合が 2 件出た。REQ-qk5y：エージェントがテストに合わせ込んだ実装を 1 件見つけた。REQ-qqvf：クエリで、種類の階層を辿る必要が出た。REQ-qw61：モジュールどうしの連携が 3 か所を超えた。REQ-qyk0：複数のエージェントを並行で動かし始めた。REQ-rym2：レビューを 3 回終えた"
	deferred_by: "DEC-d5nj"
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
