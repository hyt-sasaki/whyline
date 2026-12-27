---
name: whyline-start
description: 新しいプロジェクトで目的と制約を聞き取り、whyline を導入して最初の GOAL・SPEC・REQ を検査するときに使う。
---

# 新しいプロジェクトで最初の定義を検査する

1. 誰のために何を実現したいか、制約と譲れない点は何かを利用者に聞き、最初に確かめる振る舞いを決める。
2. 公開する場合は[公開リポジトリで使うときの手引き](https://github.com/hyt-sasaki/whyline/blob/9516b328ef05309c8aae3730ba9d509d5493cfd6/docs/public-repositories.md)を利用者と確認する。
3. 新しいプロジェクトのルートで作業し、まだ Git リポジトリでなければ `git init -b main` を実行する。
4. 配布元で `npm pack` した `@whyline/kit` のファイルとコミット SHA を確認し、`npm install --save-dev "<配布物のパス>.tgz"` で CLI を入れる。
5. 同じコミットのスキルとフックが未導入なら、`apm install "hyt-sasaki/whyline/apm#<コミット SHA>" --target claude,codex` で入れる。
6. 手元で試す場合は手順 5 に代えて `apm install "<同じコミットの配布元の絶対パス>/apm" --target claude,codex` を実行する。
7. `./node_modules/.bin/whyline init` を実行し、生成された `mise.toml` の内容を確認してから `mise trust` を実行する。
8. 比較元の `origin/main` または `main` を確認し、まだコミットがなければ `main` で `mise.toml`、`mise.lock`、`ledger/` を最初にコミットする。
9. `node_modules/@whyline/kit/ledger/schema.cue` を参照し、`ledger/project.cue` の `nodes` に最初の目的（GOAL）、仕様（SPEC）、要求（REQ）を書く。
10. REQ に確認する操作と期待する結果、確かめ方を書き、`goal` で GOAL を、SPEC の `reqs` で REQ を指す。
11. 自動で確かめる REQ は [whyline-change](../whyline-change/SKILL.md) の手順でテストか規則を用意し、未実装なら実装待ちの印を付ける。
12. `mise run check` を実行し、`whyline check` が違反を報告したら `message` と `fix` を読んで対応し、再実行する。
13. `mise run check` が通ったら、書いたファイルと三つの ID、検査結果を利用者に伝える。
