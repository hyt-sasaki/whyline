# CI に置く検査

job を足す前に、次の問いに答えます。CI には金額と時間がかかります。

- CI で止めなければ、どんな致命的な欠陥やリスクが main に入るか。CI を最後の防衛線にするのは、その答えがある検査だけです。 <!-- RULE-q7n2 -->
- 手元のタスクや既存の操作だけでは、なぜ防げないか。手元で足りるなら、検査を `mise run` のタスクか既存の操作に組み込みます。
- 結果はマージを止めるためか、判断の参考にするためか。判断の参考なら、CI ではなく手元やレビューで確かめます。

| 決まり | 理由 | 守らせる所 |
| --- | --- | --- |
| CI に置くと決めた検査は、PR の差分で判定し、落ちたらマージを止める。 | 日次で変わる外部状態や傾向だけを追う観測で、PR と無関係にマージが止まるのを防ぐ。 | 人のレビュー |
| 検査の置き場所は `mise.toml` の集約タスク（CI は `check:ci` と `check:dev-tools`、push 前は `check`、main の週次点検は `audit:weekly`）で決める。 | マージを止める検査を `check:ci` の `depends` で確認できる。`check:dev-tools` は、同じ機械で動かすと CPU を取り合って遅くなるので、別の機械で並べて動かす。 | `check:workflows` が PR で動く job の `run` を `mise run setup` と、この 2 つのタスクに限る。 |
| 並べて動かす job の結果は、必須の `check` が `needs` で受け取り、`if: always()` を付けて、全部が成功したときだけ合格にする。 | `if: always()` がないと、前の job が失敗したときに `check` がスキップされ、GitHub はスキップを合格と扱う。 | `check:workflows` |
| job と step には `continue-on-error` を書かない（`false` も不可）。 | 警告だけの job があると、成功の表示から必要な検査が通ったか分からない。 | `check:workflows` |
| PR の Artifacts の有無と見た目は CI で検査しない。手元で `artifacts:needed` と `artifacts:put` を使い、レビューでも確かめる。 <!-- RULE-z9j4 --> | Artifacts は判断を助けるもので、見逃しても致命的な欠陥にならず、CI の金額と時間に見合わない。 | 手元のタスクと人のレビュー |
| PR で動く job と、`workflow_run` で動き `statuses: write` を持つ job は `.github/required-checks.yml` に出どころとして載せ、一覧の名前を `main` の ruleset で必須にする。必須の job が `needs` で結果を待つ job は載せない。 | 必須でない検査は落ちてもマージできる。 | `check:workflows` で照合。管理者は手元で `ruleset:apply` を使う |
| Pages は main のコードだけで生成し、PR の更新は相互レビューの判定後に反映する。 | PR のコードや成果物を公開権限で実行せず、必須の検査を増やさない。 | `dashboard.yml` と手元のテスト |

`.github/required-checks.yml` の必須チェックはどれも GitHub Actions が結果を書くため、`main` の ruleset で各チェックの `integration_id` に `15368` を指定します。
`ruleset:apply` と `check:workflows` は `required-checks.ts` の定数 `githubActionsId` を共通で使います。
名前が一致していても ID が未指定か値が違う場合は、`check:workflows` が違反と直し方を、`ruleset:apply` が変更前後の値を示します。

## コミットステータスを必須にする場合

相互レビューと PR をどこまで読むかの判定では、一覧の `commit_status_from` に配信元の job を指定し、その job が書くコミットステータスを必須にします。
改名するときは一覧・ruleset と、配信する `context` を揃えます。

`workflow_run` で動く job に `permissions` があれば、`check:workflows` はその指定だけを見ます。省略したときは workflow 全体の指定を使います。
`write-all` も `statuses: write` を含みます。`workflow_run` だけで動く job には、PR で動く job の `run` を 2 コマンドに限る決まりは適用しません。

## 新しい job を足す手順

一覧に名前と出どころを足します。管理者がマージ前に PR の head を手元に取り出して `mise run ruleset:apply -- --pr <番号>` で差分を読みます。合っていれば同じコマンドに `--yes` を足して反映し、検査をやり直します。検査が通ってからマージします。
すでに開いている PR に新しい検査がなければ、`main` を取り込んでください。
