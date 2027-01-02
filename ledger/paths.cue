package ledger

// 分類の意味と当て方は schema.cue の #PathClass、分け方の理由は DEC-9wq4 にある。
// src/ の道具は impl、このリポジトリの開発用の道具は check。長く当たった先頭を使う。
paths: {
	"src/":           "impl"
	"apm/":           "impl"
	"dev/kit-tests/": "impl" // src/ と apm/ のテスト。直すときは同じ PR で変える

	"dev/":              "check"
	"rules/":            "check"
	"fixtures/":         "check"
	"scenarios/":        "check"
	"config/":           "check"
	"apm/config/":       "check" // 利用者に配る lint・依存・型の設定
	"policy/":           "check"
	"ledger/schema.cue": "check"
	"ledger/paths.cue":  "check"
	"AGENTS.md":         "check"
	".yomiyasu-words/":  "check"
	".apm/":             "check"
	".agents/":          "check"
	".claude/":          "check"
	".codex/":           "check"
	"apm.yml":           "check"
	"apm.lock.yaml":     "check"

	"acceptance/":   "contract"
	"test-support/": "contract" // 受け入れテストと dev/ のテストが使う、準備の関数
	"ledger/":       "contract"

	".github/":                "hard"
	"mise.toml":               "hard"
	"mise.lock":               "hard"
	"hk.pkl":                  "hard"
	"package.json":            "hard"
	"package-lock.json":       "hard"
	"apm/apm.yml":             "hard" // package.json と同じバージョンを書く。上げるときは同じ PR で変える
	// 解説のスキルが使う部品のバージョン。package.json とそろえるので、同じ PR で変える
	"apm/.apm/skills/whyline-explainer/scripts/package.json":      "hard"
	"apm/.apm/skills/whyline-explainer/scripts/package-lock.json": "hard"
	"tsconfig.json":           "hard"
	"oxlint.config.ts":        "hard"
	"oxlint-suppressions.json": "hard"
	".dependency-cruiser.ts": "hard"

	"docs/":      "free"
	"README.md":  "free"
	"LICENSE":    "free"
	".gitignore": "free"
}

// 読み方（SPEC-pjre、DEC-t8vn）。ここにない場所は「差分を読む」になる。
reads: {
	"src/":        "summary"
	"apm/":        "summary"
	"apm/apm.yml": "diff" // 利用者が使うバージョンを決める
	// 次の 3 つは、検査と自動マージの合否に関わらない開発用ツール
	"dev/tasks/dashboard/":     "summary"
	"dev/tasks/roadmap-issue/": "summary"
	"dev/tasks/weekly/":        "summary"

	"docs/":     "drift"
	"README.md": "drift"
	"LICENSE":   "drift"
}

// 変更の種類（SPEC-3aqd）。ledger/schema.cue は ledger/ より長く一致する。残りは開発。
kinds: {
	"src/":                          "product"
	"apm/":                          "product"
	"rules/":                        "product"
	"ledger/schema.cue":             "product"

	"ledger/":       "spec"
	"acceptance/":   "spec"
	"test-support/": "spec"
	"fixtures/":     "spec"
}
