package ledger

// A trailing slash matches a directory; the longest match wins.
paths: {
	"rules/":        "check"    // Rules and other checks
	"ledger/":       "contract" // Project goals, requirements and decisions
	"acceptance/":   "contract" // Acceptance tests
	"src/":          "impl"     // Implementation
	"docs/":         "free"     // Neither side
	"mise.toml":     "hard"     // Settings that control the check
	"package.json":  "hard"
}

// Paths matching neither product nor spec are development changes.
kinds: {
	"ledger/":    "spec"
	"docs/spec/": "spec"
	"src/":       "product"
}
