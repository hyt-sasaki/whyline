# 推奨の決まりを、読み解いたあとの形だけで確かめる。シェルの書き方の違いは acceptance/ で確かめる。
package whyline.shell_test

import data.whyline.shell

git(subcommand, args) := {"commands": [{
	"argv": array.concat(["git", subcommand], args),
	"outside": [],
	"git": {"subcommand": subcommand, "args": args},
}]}

rm(flags, outside) := {"commands": [{"argv": array.concat(array.concat(["rm"], flags), ["x"]), "outside": outside}]}

test_git_force_push if {
	every args in [["--force"], ["-f"], ["-uf", "origin"], ["origin", "main", "--force"], ["origin", "+main"], ["-fohello", "origin"], ["--mirror"]] {
		count(shell.git_force_push) == 1 with input as git("push", args)
	}
	every args in [[], ["origin", "topic"], ["--force-with-lease"], ["--follow-tags"], ["-u", "origin", "fix"], ["-of", "origin"]] {
		count(shell.git_force_push) == 0 with input as git("push", args)
	}
	count(shell.git_force_push) == 0 with input as git("commit", ["--force"])
}

test_git_reset_hard if {
	every args in [["--hard"], ["--quiet", "--hard"], ["--hard", "HEAD~1"], ["--har"]] {
		count(shell.git_reset_hard) == 1 with input as git("reset", args)
	}
	every args in [[], ["--soft", "HEAD"], ["--", "hard"]] {
		count(shell.git_reset_hard) == 0 with input as git("reset", args)
	}
}

test_git_clean if {
	every args in [["-fd"], ["-f", "-e", "node_modules"], ["-fd", "-enode_modules"], ["-f", "-e", "-n"], ["-f", "--exclude", "-n"], ["-f", "--", "-n"], ["-n", "--no-dry-run", "-f"]] {
		count(shell.git_clean) == 1 with input as git("clean", args)
	}
	every args in [["-n"], ["-nfd"], ["-f", "--dry-run"], ["-ne", "x"], ["-e", "x", "-n"]] {
		count(shell.git_clean) == 0 with input as git("clean", args)
	}
}

test_rm_rf_outside if {
	every flags in [["-rf"], ["-r", "-f"], ["-fR"], ["--recursive", "--force"], ["--rec", "--fo"]] {
		count(shell.rm_rf_outside) == 1 with input as rm(flags, ["x"])
		count(shell.rm_rf_outside) == 0 with input as rm(flags, [])
	}
	every flags in [["-r"], ["-f"], []] {
		count(shell.rm_rf_outside) == 0 with input as rm(flags, ["x"])
	}
}

# 1 つでも当たれば、ほかの安全なコマンドに隠れない。
test_any_command if {
	both := {"commands": array.concat(git("status", []).commands, git("clean", ["-fd"]).commands)}
	count(shell.git_clean) == 1 with input as both
}
