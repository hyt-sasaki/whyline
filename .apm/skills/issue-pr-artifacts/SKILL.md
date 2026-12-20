---
name: issue-pr-artifacts
description: whyline の Issue と PR の Artifacts 欄に、図や前後比較の HTML、確かめた出力、動画を載せるときに使う。何をいつ誰が載せるかは AGENTS.md の「Issue と PR の Artifacts」に従い、このスキルは作り方と載せ方、表示の制約を扱う。
---

# Issue と PR の Artifacts の作り方

何をいつ誰が載せるかは AGENTS.md の「Issue と PR の Artifacts」にある。
ここには、中身の組み立て方、形式ごとの制約、載せ方だけを書く。

## 中身を組み立てる

- 読み手が最初に答えを知りたい問いを 1 つ決め、冒頭の 3〜5 行で答える。何の話か、なぜ要るか、結論の順に書く。
- 本文（Issue・PR）の見出しを指して補う。本文の文を写さない。
- 確かめたことと、確かめていないことを分ける。確かめていないことがあれば件数と内訳を書く。
- 根拠のリンクは commit の SHA で固定した URL にする（例：`https://github.com/hyt-sasaki/whyline/blob/<SHA>/src/main.ts#L10-L20`）。ブランチ名の URL は使わない。
- 関係（依存、境界、処理の流れ、前後の違い）が理解に関わるなら図を入れる。ボックスを一列の矢印でつなぐだけにせず、まとまりや境界、分かれ道を描く。図のすぐ後に具体例を置き、例のどこが図のどこに当たるかを書く。
- 日本語は yomiyasu と tsuzuri で整える。

### 名前ごとの型

- `verification`：冒頭に確かめた commit と、通った・通らなかった・未検証の件数。続けて、確かめたことごとに手順のコマンド、変更前の出力、変更後の出力、結果。項目の名前は PR 本文の「自動の検査のほかに確かめたこと」と同じにする。
- `explainer`：前提（3〜5 行）に続けて、何がどこにあり、なぜそこにあるかをコードを開かずに読める順で示す。
  - 変更の地図：生成物を除く変更ファイルごとに役割を 1 行で書き、どのファイルや外部の何を読む・呼ぶ・直書きするかを図にする。新しい依存は既存の依存と区別する。
  - 変更前後の図：処理の流れが変わるときは、変更前と変更後の流れを図にする。
  - 決めたこと：置き場と依存の向きについて、比べた案と選んだ理由を書く。
  - 読まなくてよい所：この差分の判断に不要な定型処理などを示す。
  - コードを読む順番：根拠を確かめるコードを読む順に 3〜5 か所挙げ、行へのリンクと見る点を書く。
  - 理解を確かめる問い：2〜3 問。
- `walkthrough`：何を見せる動画か（1〜2 行）、動画や画像、見どころの時刻や場所。
- `plan`：進め方の手順、決めたこと（問い、比べた案、決めたことと理由）、まだ決めていないこと（何がそろえば決められるか）。
- `background`：なぜ要るか、今の仕組みの図、関係する REQ と定義ファイルへのリンク。

### 理解を確かめる問い

- コードを読めば答えが決まる問いにする。説明文だけで答えられる問いにしない。
- 正解がいつも一番長い、いつも同じ位置にある、といった癖を作らない。
- 不正解を選んだときの解説で、どこを読めば分かるかを示す。

## 形式を選ぶ

- Markdown：出力やコマンドの手順、画像と動画の添付。スマホでも読みやすい。迷ったらこれにする。
- HTML：図、前後の比較、理解を確かめる問い。画像や動画は添付できない。
- Issue だけで使えるもの：`plan`（中身は Markdown）と、公開されているページへのリンク。
- 種類（Markdown と HTML）は後から変えられない。同じ名前で別の種類を載せると失敗する。

## HTML で守ること

GitHub は HTML を sandbox 付きの iframe で描く。公式の文書には制約が書かれていないので、ここに挙げるのは利用者の報告による（2026-12 時点）。
実際の表示と違っていたら、この節を直す。

- `<script>` は動かない。外部の画像、CSS、フォント、CDN は読み込まれず、通信もできない。1 つのファイルで完結させ、CSS は `<style>` に書く。
- 図はインライン SVG で描く。Mermaid は CDN から読めないので、作るときに SVG に変換して埋め込む。
- 画像は `data:` URL で埋め込む。
- 開け閉めは `<details>`、切り替えや問いの答え合わせは CSS の `:checked` で作る。
  `<input>` を `<label>` の中に入れると、後ろの兄弟要素を選ぶ `~` が解説に届かない。`<input id="q1-a">`、`<label for="q1-a">`、解説の順に兄弟として並べる。
- `<meta name="viewport" content="width=device-width">` を入れ、幅 360px でも横にはみ出さないようにする。
- 文字コードは UTF-8。
- `https://` などの外部の URL は、空白を挟まずに 150 文字を超えないようにする。Markdown の外部画像や長いリンクとみなされ、投稿が content filter に断られる。commit の SHA で固定したリンクは短い SHA（7 桁）にする。画像の `data:` URL はこの制約に当たらず、6,000 文字を超えても載せられた（どちらも 2026-12 に確かめた）。

## 動画と画像

- Markdown の artifact に `--attach` で添付する。HTML には添付できない。
- 画像は PNG・JPEG・GIF・WebP・SVG で 10MB まで。動画は MP4・MOV・WebM で 100MB まで。プランによっては上限がもっと低い。
- 本文の中で `./media/after.mp4` のように参照し、同じパスを `--attach` に渡す。画像の代替テキストはパスの後ろに `#` を付けて書く。
- コマンドの振る舞いは録画よりも変更前後の出力をコードブロックで並べるほうが読みやすい。動画は操作の手順や時間の流れが要るときに使う。

## 名前

- AGENTS.md で決めた名前を使う。どれも ASCII の英小文字とハイフンで、日本語の名前は弾かれたという報告がある。
- 数字だけの名前は番号として扱われるので使わない。

## 載せる

前提：`gh` が認証済みで、リポジトリに書き込める。
PR には `gh extension install github/gh-pr-artifact` で入れる拡張を、Issue には gh 2.103.0 以降の `gh issue artifact` を使う。どちらも `gh api` の REST でもできる。

載せる前に、PR の head が手元の HEAD と同じかを確かめる。違えば作り直す。

```sh
test "$(gh api repos/hyt-sasaki/whyline/pulls/<PR番号> --jq .head.sha)" = "$(git rev-parse HEAD)"
```

PR に載せる。

```sh
# Markdown。動画や画像を添付する
gh pr-artifact publish <PR番号> --name walkthrough --body-file walkthrough.md \
  --attach ./media/after.mp4 --commit "$(git rev-parse HEAD)"

# HTML
gh pr-artifact publish <PR番号> --name explainer explainer.html --commit "$(git rev-parse HEAD)"

# 拡張がないとき（REST）。type は HTML なら embedded_html、Markdown なら generic
gh api -X PUT repos/hyt-sasaki/whyline/pulls/<PR番号>/artifacts/explainer \
  -f type=embedded_html -F body=@explainer.html -f commit_oid="$(git rev-parse HEAD)"
gh api -X PUT repos/hyt-sasaki/whyline/pulls/<PR番号>/artifacts/verification \
  -f type=generic -F body=@verification.md -f commit_oid="$(git rev-parse HEAD)"
```

Issue に載せる。載せ直すときは artifact の番号を指定して更新する。前の内容はバージョンの履歴に残る。

```sh
gh issue artifact create <Issue番号> plan.md --type plan --name plan
gh issue artifact create <Issue番号> background.html --name background

# 載せ直す（REST）。番号は一覧で調べる
gh api repos/hyt-sasaki/whyline/issues/<Issue番号>/artifacts --jq '.[] | [.number, .name] | @tsv'
gh api -X PATCH repos/hyt-sasaki/whyline/issues/<Issue番号>/artifacts/<番号> -F body=@plan.md
```

載せたら、Artifacts 欄を開いて表示を確かめる。
PR の Artifacts がどの commit にひも付いているかは次で見る。

```sh
gh api 'repos/hyt-sasaki/whyline/pulls/<PR番号>/artifacts?commit_oid=all' --jq '.[] | [.name, .commit_oid] | @tsv'
```
