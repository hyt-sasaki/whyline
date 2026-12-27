---
name: whyline-upstream
description: 作りたいものを GOAL・GROUP・REQ と Decision に整理し、検査の PR を出すときに使う。
---

# 作りたいものを要求と決定に分けて検査の PR を出す

1. 誰が何をできるようにしたいかを利用者に聞き、`ledger/` の定義ファイルで関連する ID と、今回変える範囲を確認する。
2. `node_modules/@whyline/kit/ledger/schema.cue` を参照し、目的と達成の目安を GOAL に、要求（REQ）を束ねる見出しを GROUP の `title` に書く。
3. 操作や入力、外から観測できる結果と確かめ方を REQ に書き、REQ の `goal` に GOAL の ID を入れる。
   GROUP の `reqs` に、その見出しで束ねる REQ の ID を並べる。
4. 選んだ案と理由、戻しやすさ（`reversibility`）、見直し条件（`revisit_if`）を Decision に書き、`depends_on` で対象の REQ を指す。
5. 利用者と合意した受け入れテストか規則を用意し、未実装の REQ には [whyline-change](../whyline-change/SKILL.md) の手順で実装待ちの印を付ける。
6. `mise run check` を実行し、`whyline check` の違反は `message` と `fix` を読んで対応する。
7. 検査が通ったら、変えた定義の ID と確かめ方を添えて検査の PR を出し、利用者に URL を伝える。
