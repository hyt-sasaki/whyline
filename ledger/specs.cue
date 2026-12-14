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

nodes: "SPEC-ynxh": {
	kind:  "Spec"
	title: "定義ファイルと整合性検査"
	reqs: ["REQ-gcs4", "REQ-nwaz", "REQ-zdez", "REQ-fk92", "REQ-wfs3"]
}

nodes: "REQ-gcs4": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "定義ファイルに未定義の項目、型の誤り、書式に合わない ID があると、whyline check は違反を出す"
	verify:    "test"
}

nodes: "REQ-nwaz": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "存在しない ID への参照は違反になる（定義ファイルの中と、テストや規則のファイル名からの参照）"
	verify:    "rule"
}

nodes: "REQ-zdez": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "cue を実行できない、書き出しに失敗した、git の基準が取れないときは「評価できない」を返し、合格にしない"
	verify:    "test"
}

nodes: "REQ-fk92": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "違反は 1 件を JSON 1 行（rule・verdict・id・message・fix）で出し、終了コードは 0（見つからず）・1（違反）・2（評価できない）"
	verify:    "test"
}

nodes: "REQ-wfs3": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "規則ごとに合格と違反のフィクスチャが 1 つずつなければ落ちる。違反のフィクスチャで赤くならない規則も落ちる"
	verify:    "test"
}

nodes: "SPEC-m6nf": {
	kind:  "Spec"
	title: "雛形とスキル"
	reqs: ["REQ-mvyg"]
}

nodes: "REQ-mvyg": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "空のリポジトリで whyline init を実行すると雛形が置かれ、何も足さずに mise run check が通る"
	verify:    "test"
}
