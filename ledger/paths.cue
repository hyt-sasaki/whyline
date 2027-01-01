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
	"tsconfig.json":           "hard"
	"oxlint.config.ts":        "hard"
	"oxlint-suppressions.json": "hard"
	".dependency-cruiser.mjs": "hard"

	"docs/":      "free"
	"README.md":  "free"
	"LICENSE":    "free"
	".gitignore": "free"
}

// 読み方（SPEC-pjre）。ここにない場所は「差分を読む」になる。
reads: {
	"docs/":     "drift"
	"README.md": "drift"
	"LICENSE":   "drift"
}

// 変更の種類（SPEC-3aqd）。ledger/schema.cue は ledger/ より長く一致する。残りは開発。
kinds: {
	"src/":                          "product"
	"apm/":                          "product"
	"rules/":                        "product"
	"config/dependency-cruiser.cjs": "product"
	"config/layers/":                "product"
	"config/tsconfig.json":          "product"
	"ledger/schema.cue":             "product"

	"ledger/":       "spec"
	"acceptance/":   "spec"
	"test-support/": "spec"
	"fixtures/":     "spec"
}
