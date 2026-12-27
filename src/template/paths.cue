package ledger

// A trailing slash matches a directory; the longest match wins.
paths: {
	"rules/":        "check"    // Rules and other checks
	"ledger/paths.cue": "check"
	"ledger/":       "contract" // Project goals, requirements and decisions
	"acceptance/":   "contract" // Acceptance tests
	"src/":          "impl"     // Implementation
	"docs/":         "free"     // Neither side
	"mise.toml":     "hard"     // Settings that control the check
	"mise.lock":     "hard"
	"package.json":  "hard"
	"oxlint.config.ts":        "hard"
	".dependency-cruiser.cjs": "hard"
	"tsconfig.json":           "hard"
}

// Paths matching neither product nor spec are development changes.
// If you keep specifications elsewhere, add that path as "spec".
kinds: {
	"ledger/": "spec"
	"src/":    "product"
}
