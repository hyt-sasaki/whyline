# CI に置く検査

| 決まり | 理由 | 守らせる所 |
| --- | --- | --- |
| PR の差分で判定でき、落ちたらマージを止める検査だけを置く。 | 日次で変わる外部状態や傾向だけを追う観測で、PR と無関係にマージが止まるのを防ぐ。 | 人のレビュー |
| job と step には `continue-on-error` を書かない（`false` も不可）。 | 警告だけの job があると、成功の表示から必要な検査が通ったか分からない。 | `check:workflows` |
| PR で動く通常の job は、固定の表示名（`name`、なければ job ID）を `main` の ruleset で必須にする。 | 必須でない job は落ちてもマージできる。 | `check:workflows` |

## 相互レビューの例外

`cross-review.yml` の `publish-status` が成功しても、レビューがそろったとは限りません。
`check:workflows` は job の表示名ではなく、同じ head に書くコミットステータス名を `publish-status` の `env.REVIEW_STATUS` から読んで照合するので、改名するときはその設定を直してください。

## 新しい job を足す手順

PR を出し、`check:workflows` が出す未登録の名前を管理者が ruleset に登録したら、検査をやり直します。
すでに開いている PR に新しい検査がなければ、`main` を取り込んでください。
