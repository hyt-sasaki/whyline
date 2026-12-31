# キットが配る、シェルのコマンドの推奨の決まり（SPEC-b8mt）。input の形は SPEC-k602 にある。
# プロジェクトは policy/ に「deny contains msg if some msg in shell.<名前>」と 1 行書いて選ぶ。
package whyline.shell

git_force_push contains "強制 push は止めています。--force-with-lease を使ってください。" if {
	some command in input.commands
	command.git.subcommand == "push"
	some arg in command.git.args
	forces(arg)
}

# git は、長い旗の名前を途中まで書いても受け取る。--mirror は、リモートのブランチを強制で合わせる。
forces(arg) if regex.match(`^(--force|--m[a-z]*)$`, arg)

# まとめ書きは、値を取らない文字だけが前に続く f を読む。-o は値を取るので「-of」の f は値、「-fohello」の f は強制。
forces(arg) if regex.match(`^-[46dnquv]*f`, arg)

forces(arg) if regex.match(`^\+.+`, arg)

git_reset_hard contains "git reset --hard は止めています。変更を残すなら git stash を使ってください。" if {
	some command in input.commands
	command.git.subcommand == "reset"
	some arg in command.git.args
	regex.match(`^--h[a-z]*$`, arg)
}

git_clean contains "git clean は止めています。消えるファイルは git clean -n で確かめられます。" if {
	some command in input.commands
	command.git.subcommand == "clean"
	not dry_run(command.git.args)
}

# 許す側の例外なので、確かに -n と読めるときだけ認める。「--」より後ろと、-e（--exclude）が取る値は数えない。
# 本物の git と結果を比べるテストが fixtures/policy.test.ts にある。
dry_run(args) if {
	some i, arg in args
	regex.match(`^(--dry-run$|-[dfiqxX]*n)`, arg)
	not "--" in array.slice(args, 0, i)
	not exclude_value(args, i)
	not negated(args)
}

# --no-dry-run があると、-n があっても消える。
negated(args) if {
	some arg in args
	startswith(arg, "--no")
}

exclude_value(args, i) if regex.match(`^(--e[a-z]*|-[dfinqxX]*e)$`, args[i - 1])

rm_rf_outside contains "作業フォルダーの外の rm -rf は止めています。" if {
	some command in input.commands
	command.argv[0] == "rm"
	count(command.outside) > 0
	flag(command.argv, `^(--r[a-z]*|-[a-zA-Z]*[rR][a-zA-Z]*)$`)
	flag(command.argv, `^(--f[a-z]*|-[a-zA-Z]*f[a-zA-Z]*)$`)
}

flag(argv, pattern) if {
	some arg in argv
	regex.match(pattern, arg)
}
