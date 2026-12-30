_sessionStart: {
	type: "command"
	command: #"""
		(root=$(git rev-parse --show-toplevel) && MISE_AUTO_INSTALL=false MISE_OFFLINE=true mise -C "$root" exec -- node dev/session-start.ts) 2>/dev/null || printf '%s\n' 'whyline の残りの計画を取得できませんでした。ルートで `mise exec -- node src/main.ts query roadmap` を試してください。'
		"""#
	timeout: 5
}

_guard: {
	type: "command"
	command: #"""
		(root=$(git rev-parse --show-toplevel) && cd "$root" && . ./src/kernel/guard-env.sh && exec node --permission --allow-fs-read="$root" "$@" --allow-child-process --disable-warning=PERM0002 src/kernel/guard.ts) || exit 1
		"""#
	timeout: 5
}

_editFeedback: {
	type: "command"
	command: #"""
		(root=$(git rev-parse --show-toplevel) && cd "$root" && . ./src/kernel/guard-env.sh && exec node --single-threaded --permission --allow-fs-read="$root" "$@" --allow-child-process --disable-warning=PERM0002 src/edit-feedback.ts) || exit 1
		"""#
	timeout: 2
}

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
