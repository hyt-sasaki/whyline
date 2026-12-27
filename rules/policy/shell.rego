# キットが配る、シェルのコマンドの推奨の決まり（REQ-b8mt）。input の形は REQ-k602 にある。
# プロジェクトは policy/ に「deny contains msg if some msg in shell.<名前>」と 1 行書いて選ぶ。
package whyline.shell

git_force_push contains "強制 push は止めています。--force-with-lease を使ってください。" if {
	some command in input.commands
	command.git.subcommand == "push"
	some arg in command.git.args
	regex.match(`^(--force|-[46dfnoquv]*f[46dfnoquv]*|\+.+)$`, arg)
}

git_reset_hard contains "git reset --hard は止めています。変更を残すなら git stash を使ってください。" if {
	some command in input.commands
	command.git.subcommand == "reset"
	"--hard" in command.git.args
}

git_clean contains "git clean は止めています。消えるファイルは git clean -n で確かめられます。" if {
	some command in input.commands
	command.git.subcommand == "clean"
	not dry_run(command.git.args)
}

# -e は値を取る。「-enode_modules」の n を -n と読まないよう、値を取らない文字だけを許す。
dry_run(args) if {
	some arg in args
	regex.match(`^(--dry-run|-[dfiqxX]*n[dfinqxX]*)$`, arg)
}

rm_rf_outside contains "作業フォルダーの外の rm -rf は止めています。" if {
	some command in input.commands
	command.argv[0] == "rm"
	count(command.outside) > 0
	flag(command.argv, `^(--recursive|-[a-zA-Z]*[rR][a-zA-Z]*)$`)
	flag(command.argv, `^(--force|-[a-zA-Z]*f[a-zA-Z]*)$`)
}

flag(argv, pattern) if {
	some arg in argv
	regex.match(pattern, arg)
}
