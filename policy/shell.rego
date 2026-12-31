# このリポジトリで止めるコマンド。推奨の中身は rules/policy/shell.rego にある（SPEC-b8mt）。
package policy

import data.whyline.shell

deny contains msg if some msg in shell.git_force_push

deny contains msg if some msg in shell.git_reset_hard

deny contains msg if some msg in shell.git_clean

deny contains msg if some msg in shell.rm_rf_outside
