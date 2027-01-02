package ledger

// A trailing slash matches a directory; the longest match wins.
paths: {
	"rules/":        "check"    // Rules and other checks
	"policy/":       "check"
	"ledger/paths.cue": "check"
	"AGENTS.md":     "check"
	"CLAUDE.md":     "check"
	".agents/":      "check"
	".claude/":      "check"
	".codex/":       "check"
	".apm/":         "check"
	"apm.yml":       "check"
	"apm.lock.yaml": "check"
	"ledger/":       "contract" // Project goals, requirements and decisions
	"acceptance/":   "contract" // Acceptance tests
	"src/":          "impl"     // Implementation
	"docs/":         "free"     // Neither side
	"README.md":     "free"
	"LICENSE":       "free"
	".gitignore":    "free"
	"mise.toml":     "hard"     // Settings that control the check
	"mise.lock":     "hard"
	".npmrc":        "hard"
	"package.json":  "hard"
	"package-lock.json": "hard"
	".github/":      "hard"
	"oxlint.config.ts":        "hard"
	".dependency-cruiser.cjs": "hard"
	".dependency-cruiser.ts":  "hard"
	"tsconfig.json":           "hard"
}

// How a person reads a change: "diff" (the diff), "summary" (a summary of the change),
// or "drift" (only differences from your intent). Paths not listed here are "diff".
reads: {
	// "docs/": "drift"
}

// Paths matching neither product nor spec are development changes.
// If you keep specifications elsewhere, add that path as "spec".
kinds: {
	"ledger/": "spec"
	"src/":    "product"
}
