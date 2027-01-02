package ledger

import "list"

// whyline 自身の「できること地図」で使う割り当て表。
capabilityMap: {
	#Table: {
		entries: [...{
			name: string & !="" & !="割り当てなし"
			type: "cli" | "library" | "automation" | "screen" | "api"
		}]
		conditions: ["正常系", "拒否・エラー", "境界・状態", "出力・終了", "性能・制約"]
		places: [...{
			id:        =~"^(REQ|SPEC)-"
			entry:     or(_names)
			condition: or(conditions)
		}]
		_names: [for e in entries {e.name}] & list.UniqueItems
		_ids:   [for p in places {p.id}] & list.UniqueItems
	}

	// 入口と受け入れ条件は #206 の推定。並び順は地図の行と列に合わせる。
	#Table
	entries: [
		{name: "whyline init", type: "cli"},
		{name: "whyline check", type: "cli"},
		{name: "whyline query impact", type: "cli"},
		{name: "whyline query roadmap", type: "cli"},
		{name: "whyline test", type: "cli"},
		{name: "whyline route", type: "cli"},
		{name: "domain / 状態遷移", type: "library"},
		{name: "init workflow / adopt", type: "cli"},
		{name: "query structure / show", type: "cli"},
		{name: "review / guard", type: "cli"},
		{name: "Hooks / CI / 規約", type: "automation"},
	]

	// 要件か仕様を追加したら、入口と条件を 1 件 1 行で書く。
	places: [
		{id: "REQ-mvyg", entry: "whyline init", condition: "正常系"},
		{id: "REQ-csb2", entry: "whyline init", condition: "正常系"},
		{id: "REQ-d5fk", entry: "whyline init", condition: "正常系"},
		{id: "SPEC-c7ht", entry: "whyline init", condition: "正常系"},
		{id: "SPEC-80xn", entry: "whyline init", condition: "正常系"},
		{id: "SPEC-ppab", entry: "whyline init", condition: "境界・状態"},
		{id: "SPEC-n6vc", entry: "whyline init", condition: "正常系"},
		{id: "REQ-pap6", entry: "whyline init", condition: "拒否・エラー"},
		{id: "REQ-bt3z", entry: "whyline init", condition: "境界・状態"},
		{id: "REQ-w9qt", entry: "whyline init", condition: "性能・制約"},
		{id: "REQ-bet8", entry: "whyline init", condition: "性能・制約"},
		{id: "SPEC-5wnr", entry: "whyline init", condition: "拒否・エラー"},
		{id: "SPEC-fg0f", entry: "whyline init", condition: "出力・終了"},

		{id: "SPEC-t6kc", entry: "whyline check", condition: "正常系"},
		{id: "REQ-gcs4", entry: "whyline check", condition: "正常系"},
		{id: "REQ-mmw4", entry: "whyline check", condition: "正常系"},
		{id: "SPEC-zs6k", entry: "whyline check", condition: "正常系"},
		{id: "SPEC-ed56", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-2cmn", entry: "whyline check", condition: "正常系"},
		{id: "REQ-26ed", entry: "whyline check", condition: "正常系"},
		{id: "SPEC-85te", entry: "whyline check", condition: "性能・制約"},
		{id: "REQ-s4mk", entry: "whyline check", condition: "正常系"},
		{id: "REQ-nwaz", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-zdez", entry: "whyline check", condition: "拒否・エラー"},
		{id: "REQ-38cs", entry: "whyline check", condition: "拒否・エラー"},
		{id: "REQ-j0fd", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-46rd", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-8x8h", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-eqx7", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-v8wg", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-bst4", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-zvpj", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-5tdj", entry: "whyline check", condition: "拒否・エラー"},
		{id: "REQ-f8py", entry: "whyline check", condition: "境界・状態"},
		{id: "REQ-cq9n", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-2r3z", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-c8zs", entry: "whyline check", condition: "境界・状態"},
		{id: "SPEC-4vjv", entry: "whyline check", condition: "境界・状態"},
		{id: "SPEC-y9eb", entry: "whyline check", condition: "境界・状態"},
		{id: "SPEC-fk92", entry: "whyline check", condition: "出力・終了"},
		{id: "REQ-6v0f", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-rjm1", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-7y50", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-fxz3", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-3qxr", entry: "whyline check", condition: "拒否・エラー"},
		{id: "SPEC-xwdv", entry: "whyline check", condition: "境界・状態"},
		{id: "SPEC-b2ks", entry: "whyline check", condition: "境界・状態"},
		{id: "SPEC-8wxb", entry: "whyline check", condition: "拒否・エラー"},
		{id: "REQ-w6k2", entry: "whyline check", condition: "出力・終了"},
		{id: "REQ-695g", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-3a8s", entry: "whyline check", condition: "出力・終了"},
		{id: "REQ-m6vq", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-9nqe", entry: "whyline check", condition: "出力・終了"},
		{id: "SPEC-3xr7", entry: "whyline check", condition: "性能・制約"},

		{id: "SPEC-e3mf", entry: "whyline query impact", condition: "正常系"},
		{id: "REQ-h2vc", entry: "whyline query impact", condition: "正常系"},
		{id: "SPEC-4wd7", entry: "whyline query impact", condition: "境界・状態"},
		{id: "SPEC-n2qg", entry: "whyline query impact", condition: "出力・終了"},

		{id: "REQ-t5kd", entry: "whyline query roadmap", condition: "正常系"},
		{id: "SPEC-m3vy", entry: "whyline query roadmap", condition: "境界・状態"},
		{id: "SPEC-h7cn", entry: "whyline query roadmap", condition: "出力・終了"},
		{id: "SPEC-gw3j", entry: "whyline query roadmap", condition: "正常系"},
		{id: "REQ-v7k2", entry: "whyline query roadmap", condition: "拒否・エラー"},
		{id: "REQ-7rj7", entry: "whyline check", condition: "正常系"},
		{id: "SPEC-d6aq", entry: "whyline query roadmap", condition: "境界・状態"},
		{id: "SPEC-7hcx", entry: "whyline query roadmap", condition: "境界・状態"},
		{id: "SPEC-m8kt", entry: "whyline query roadmap", condition: "境界・状態"},
		{id: "SPEC-r5ye", entry: "whyline query roadmap", condition: "拒否・エラー"},

		{id: "REQ-wfs3", entry: "whyline test", condition: "正常系"},
		{id: "REQ-29tc", entry: "whyline test", condition: "拒否・エラー"},
		{id: "SPEC-v6tn", entry: "whyline test", condition: "拒否・エラー"},
		{id: "SPEC-h6pv", entry: "whyline test", condition: "拒否・エラー"},
		{id: "SPEC-32hr", entry: "whyline test", condition: "出力・終了"},
		{id: "SPEC-k9q0", entry: "whyline test", condition: "出力・終了"},
		{id: "SPEC-sp31", entry: "whyline test", condition: "境界・状態"},
		{id: "REQ-8nye", entry: "whyline test", condition: "境界・状態"},
		{id: "REQ-ndrt", entry: "whyline test", condition: "出力・終了"},
		{id: "SPEC-q7vt", entry: "whyline test", condition: "出力・終了"},
		{id: "SPEC-tbfe", entry: "whyline test", condition: "性能・制約"},

		{id: "REQ-v6hr", entry: "whyline route", condition: "正常系"},
		{id: "SPEC-pjre", entry: "whyline route", condition: "正常系"},
		{id: "SPEC-r6pj", entry: "whyline route", condition: "境界・状態"},
		{id: "SPEC-3aqd", entry: "whyline route", condition: "出力・終了"},
		{id: "SPEC-6edn", entry: "whyline route", condition: "出力・終了"},
		{id: "SPEC-92k8", entry: "whyline route", condition: "出力・終了"},

		{id: "REQ-2htc", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-2sa6", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-3k90", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-3rch", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-43k0", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-47v0", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "SPEC-bg32", entry: "domain / 状態遷移", condition: "境界・状態"},
		{id: "SPEC-w3h1", entry: "domain / 状態遷移", condition: "境界・状態"},
		{id: "REQ-4tqd", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-5vp6", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-qw61", entry: "domain / 状態遷移", condition: "拒否・エラー"},
		{id: "REQ-0tke", entry: "domain / 状態遷移", condition: "出力・終了"},
		{id: "REQ-1rkk", entry: "domain / 状態遷移", condition: "出力・終了"},
		{id: "REQ-3qw6", entry: "domain / 状態遷移", condition: "出力・終了"},
		{id: "REQ-awsp", entry: "domain / 状態遷移", condition: "出力・終了"},
		{id: "REQ-bjh4", entry: "domain / 状態遷移", condition: "出力・終了"},

		{id: "REQ-5y0y", entry: "init workflow / adopt", condition: "正常系"},
		{id: "REQ-kdzf", entry: "init workflow / adopt", condition: "拒否・エラー"},

		{id: "REQ-qyk0", entry: "query structure / show", condition: "正常系"},
		{id: "REQ-629a", entry: "query structure / show", condition: "出力・終了"},
		{id: "REQ-e3r2", entry: "query structure / show", condition: "出力・終了"},

		{id: "REQ-8z88", entry: "review / guard", condition: "正常系"},
		{id: "REQ-5vw6", entry: "review / guard", condition: "拒否・エラー"},
		{id: "REQ-7ydd", entry: "review / guard", condition: "性能・制約"},

		{id: "REQ-tv22", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "SPEC-8xgw", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-bnem", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-jczd", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-p048", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-rym2", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-kkd8", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "REQ-at3w", entry: "Hooks / CI / 規約", condition: "正常系"},
		{id: "SPEC-avk3", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "SPEC-7dhv", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-92ng", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-abcq", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-drdf", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-dzt8", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-ezm9", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-gkbh", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-gzfh", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-j8mc", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-kjyt", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-ne7m", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-nq55", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "SPEC-b8mt", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "SPEC-2g45", entry: "Hooks / CI / 規約", condition: "境界・状態"},
		{id: "SPEC-x3st", entry: "Hooks / CI / 規約", condition: "境界・状態"},
		{id: "SPEC-hq6t", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-j9tf", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "SPEC-p8th", entry: "Hooks / CI / 規約", condition: "拒否・エラー"},
		{id: "REQ-2vgv", entry: "Hooks / CI / 規約", condition: "境界・状態"},
		{id: "REQ-jv5k", entry: "Hooks / CI / 規約", condition: "境界・状態"},
		{id: "REQ-amv5", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-vvf7", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-qprx", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-fad6", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-gvn8", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "SPEC-k602", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "SPEC-c4wn", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-w3ny", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "SPEC-8vhv", entry: "Hooks / CI / 規約", condition: "出力・終了"},
		{id: "REQ-x7kd", entry: "Hooks / CI / 規約", condition: "性能・制約"},
		{id: "REQ-92z5", entry: "Hooks / CI / 規約", condition: "性能・制約"},
		{id: "REQ-9rsr", entry: "Hooks / CI / 規約", condition: "性能・制約"},
		{id: "REQ-bpjm", entry: "Hooks / CI / 規約", condition: "性能・制約"},
		{id: "REQ-qk5y", entry: "Hooks / CI / 規約", condition: "性能・制約"},
		{id: "REQ-qqvf", entry: "Hooks / CI / 規約", condition: "性能・制約"},
	]
}
