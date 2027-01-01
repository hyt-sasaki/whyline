import "list"

#IDPattern:    "^RULE-[a-z0-9]{4}$"
#Unwritten:    "検査をまだ書いていない"
#External:     "リポジトリの外で守っている"
#LocalCheck:   "CI に置かないと決めた"
#NonBlankLine: !~"[\r\n\u2028\u2029]" & =~"[^\\s\\p{Z}\u000b\ufeff]"

#LocalCheckHint: "「\(#LocalCheck)」は、手元で走らせる検査があり、CI に置かない理由が .github/workflows/AGENTS.md にある規則だけに使ってください。"

#ModelNameHint: "版の付いたモデル名（例：claude-opus-5-6）を書いてください。"
#ModelName:     #NonBlankLine & (=~"[0-9]" | error(#ModelNameHint))

models!: [...#ModelName]

// JSON を JavaScript で読み取るときに番号が丸まらないよう、移行前の Number.isSafeInteger と同じ上限を使う。
#MaxSafeInteger: 9_007_199_254_740_991

#Rules: {
	if models == _|_ {
		error("models は現在使っているモデル名のリストです。\(#ModelNameHint)")
	}

	[!~#IDPattern]: error("ID は RULE- の後に英小文字・数字を合わせて4文字書いてください。")
	[=~#IDPattern]: {
		// 必須の欄が抜けたときも、値が型に合わないときも、同じ直し方を示す。
		category!: {"安全" | "正本" | "道具" | "進め方" | "書き方" | error("「\(self)」は選べません。")}
		if category == _|_ {
			error("category を 安全・正本・道具・進め方・書き方 のいずれかにしてください。")
		}

		assumes!: {"project" | "model" | error("「\(self)」は選べません。")}
		if assumes == _|_ {
			error("assumes はリポジトリの決まりなら project、モデルの弱さを補う規則なら model にしてください。")
		}
		if assumes == "model" {
			tested_on!: [...#ModelName]
			if tested_on == _|_ {
				error("assumes が model の規則は tested_on に確かめたモデル名をリストで書いてください。未検証なら [] にしてください。")
			}
		}
		if assumes == "project" {
			tested_on?: error("assumes が project の規則から tested_on を削除してください。")
		}

		why_prose!: {"機械では決められない" | #Unwritten | #External | #LocalCheck | error("「\(self)」は選べません。")}
		if why_prose == _|_ {
			error("why_prose を 機械では決められない・\(#Unwritten)・\(#External)・\(#LocalCheck) のいずれかにしてください。" +
				"「\(#External)」は GitHub の ruleset など、リポジトリの外で違反を実際に止める仕組みがある規則だけに使ってください。" +
				#LocalCheckHint)
		}

		if why_prose == #External {
			enforced_by!: #NonBlankLine
			if enforced_by == _|_ {
				error("「\(#External)」の規則は enforced_by に違反を止める仕組みの名前を空欄でない1行で書いてください（例：GitHub の ruleset の必須チェック）。" +
					"仕組みがなければ why_prose を選び直してください。" + #LocalCheckHint)
			}
		}
		if why_prose != #External {
			enforced_by?: error("why_prose が「\(#External)」以外の規則から enforced_by を削除してください。")
		}

		if why_prose == #Unwritten {
			next!: #NonBlankLine
			if next == _|_ {
				error("「\(#Unwritten)」の規則は next に検査へ移す道筋を空欄でない1行で書いてください。")
			}
		}
		if why_prose != #Unwritten {
			next?: error("next は why_prose が「\(#Unwritten)」の規則だけに書いてください。")
		}

		broken!: [...int & >0 & <=#MaxSafeInteger]
		if broken == _|_ {
			error("broken には Issue または PR の番号を \(#MaxSafeInteger) 以下の正の整数のリストで書いてください。不明なら [] にしてください。")
		}
	}
}

rules: #Rules

// 週次の点検で、規則ごとにまだ確かめていないモデルだけを示す。
_untested: {
	for id, rule in rules if rule.assumes == "model" {
		let missing = [for name in models if !list.Contains(rule.tested_on, name) {name}]
		if len(missing) > 0 {
			(id): missing
		}
	}
}

// 使うモデルを替えるときは、この一覧だけを更新する。
models: ["gpt-6.3-astra", "claude-opus-5-6", "claude-sonnet-5-6"]

rules: "RULE-r9c4": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-q2j8": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-w3f6": {
	category:  "安全"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "check:workflows が守る部分と、レビューでしか確かめられない部分に分ける。"
	broken:    []
}

rules: "RULE-u6v3": {
	category:  "道具"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "スキルの配置先に追加されたファイルを落とす検査を書く。"
	broken:    []
}

rules: "RULE-h3s5": {
	category:  "書き方"
	assumes:   "model"
	tested_on: []
	why_prose: "検査をまだ書いていない"
	next:      "変更された .md に yomiyasu の lint を CI でかける。"
	broken:    []
}

rules: "RULE-f4m7": {
	category:  "進め方"
	assumes:   "model"
	tested_on: []
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-k2t7": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-p8w2": {
	category:  "安全"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-e6n9": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "公開する文面の固定の禁止表記だけ、差分やPR本文の検査にできるか試す。"
	broken:    []
}

rules: "RULE-c5z3": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-k4b8": {
	category:  "進め方"
	assumes:   "project"
	why_prose: "CI に置かないと決めた"
	broken:    []
}

rules: "RULE-d7s6": {
	category:  "安全"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "検査を止めるコメントは `mise run check:lint-comments` が見つける。残りの、追加した skip と todo を先に検出する。"
	broken:    []
}

rules: "RULE-x9v4": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-b3m6": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-p6dn": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-w8hc": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-g8q2": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-j5n7": {
	category:  "正本"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "受け入れテストの置き場を、ファイル名の REQ ID と照合できるか試す。"
	broken:    []
}

rules: "RULE-s7pm": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

// 意味を保つ書き換えかどうかは人が判断する。新しい REQ を Decision が指すかは check:req-decisions で検査する。
rules: "RULE-m2p9": {
	category:  "進め方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-s6y3": {
	category:  "正本"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "置き換え関係の両端の状態と、置き換え先に depends_on がないことを検査する。"
	broken:    [89]
}

rules: "RULE-v4c8": {
	category:  "正本"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-z7h5": {
	category:  "書き方"
	assumes:   "project"
	why_prose: "検査をまだ書いていない"
	next:      "REQ の category の有無と、設計行列の行が function / interface だけかを別々に確かめる。"
	broken:    []
}

rules: "RULE-g6t8": {
	category:  "進め方"
	assumes:   "project"
	why_prose: "CI に置かないと決めた"
	broken:    [104]
}

rules: "RULE-q7n2": {
	category:  "安全"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-z9j4": {
	category:  "進め方"
	assumes:   "project"
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-t3r8": {
	category:  "進め方"
	assumes:   "model"
	tested_on: []
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-n6d2": {
	category:  "進め方"
	assumes:   "model"
	tested_on: []
	why_prose: "機械では決められない"
	broken:    []
}

rules: "RULE-n5w2": {
	category:  "進め方"
	assumes:   "model"
	tested_on: []
	why_prose: "機械では決められない"
	broken:    []
}
