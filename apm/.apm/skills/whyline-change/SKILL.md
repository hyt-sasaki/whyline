---
name: whyline-change
description: whyline を導入したプロジェクトの Issue を、検査の PR と実装の PR に分けて進めるときに使う。
---

# Issue の検査を先に出し、実装を別の PR で出す

1. リポジトリのルートで `mise exec -- ./node_modules/.bin/whyline query roadmap` を実行し、出力の説明に従って、対象の Issue と照らし合わせる。
2. 利用者と対象の REQ、変更範囲、完了条件を確認し、検査の PR がすでにあれば内容を読んで手順 6 に進む。
   手順 1 の `context` の行にある使われ方（`usage`）と合わない点があれば、作り始める前に利用者に聞く。
   次の方向（`direction`）は、同じ REQ を満たす 2 つの作り方から選ぶときだけに使い、機能を足す理由にしない。
3. 検査の PR がなければ、対象の REQ とそれを確かめる受け入れテストを用意する。受け入れテストは `acceptance/<REQ の ID>.<確かめること>.test.ts` に `node:test` で書く。
4. 未実装の REQ ごとに `ledger/pending/<REQ の ID>.cue` を作り、`package ledger` の次の行に実装待ちの印 `pending: "<REQ の ID>": true` を書く。
5. `mise run check` が通ったら、対象の REQ と実装待ちの印を確認し、Issue にリンクして検査の PR を先に出す。
6. 検査の PR がマージされたら、その変更を含む別のブランチで実装し、対象の REQ の印だけを外して `mise run check` を実行する。
7. 検査の PR でも実装の PR でも、検査に失敗したら提出を保留し、`whyline check` の違反は `message` と `fix` を読む。
8. コードを直すか、意図を見直して定義と検査を直すか、理由と見直し条件を Decision に残して例外とするかを利用者と決める。
9. 意図の変更と例外は検査の PR（マージ後なら新しい検査の PR）で扱い、対応後に同じ検査をやり直す。
10. 検査が通ったら、Issue と検査の PR へのリンクを添えて実装の PR を出す。
