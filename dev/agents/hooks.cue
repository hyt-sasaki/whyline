import "strings"

_sessionStart: {
	type: "command"
	command: #"""
		(root=$(git rev-parse --show-toplevel) && MISE_AUTO_INSTALL=false MISE_OFFLINE=true mise -C "$root" exec -- node apm/.apm/hooks/session-start.cjs node src/main.ts) 2>/dev/null || printf '%s\n' 'whyline の残りの計画を取得できませんでした。ルートで `mise exec -- node src/main.ts query roadmap` を試してください。'
		"""#
	timeout: 5
}

// src/kernel/permissions.json から渡される。空か、知らない置き換え先があれば書き出さない。
guard:   [_option, ..._option]
_option: =~#"^[^{}]*(\{(project|kit)\})?$"#

// このリポジトリではキットもプロジェクトも $root なので、{kit} の指定は要らない。
// "$@" は guard-env.sh が足す、キャッシュの読み書きの許可。
_permissions: strings.Join([for flag in guard if !strings.HasSuffix(flag, "{kit}") {
	strings.Replace(flag, "{project}", #""$root" "$@""#, 1)
}], " ")

_node: {
	#file:    string
	#options: string | *""
	type:     "command"
	command: """
		(root=$(git rev-parse --show-toplevel) && cd "$root" && . ./src/kernel/guard-env.sh && exec node \(#options)\(_permissions) \(#file)) || exit 1
		"""
	timeout: int
}

_guard:        _node & {#file: "src/kernel/guard.ts", timeout: 5}
_editFeedback: _node & {#file: "src/edit-feedback.ts", #options: "--single-threaded ", timeout: 2}

for agent, tools in {
	claude: {pre: "^(Edit|Write|NotebookEdit|Bash)$", post: "^(Edit|Write|NotebookEdit)$"}
	codex:  {pre: "^(apply_patch|Bash)$", post: "^apply_patch$"}
} {
	(agent): {
		SessionStart: [{hooks: [_sessionStart]}]
		PreToolUse:   [{matcher: tools.pre, hooks: [_guard]}]
		PostToolUse:  [{matcher: tools.post, hooks: [_editFeedback]}]
	}
}
