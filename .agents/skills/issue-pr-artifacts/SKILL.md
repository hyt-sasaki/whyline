---
name: issue-pr-artifacts
description: whyline の Issue と PR の Artifacts 欄に、図や前後比較の HTML、確かめた出力、動画を載せるときに使う。何をいつ誰が載せるかは AGENTS.md の「Issue と PR の Artifacts」に従い、このスキルは作り方と載せ方、表示の制約を扱う。
---

# Issue と PR の Artifacts の作り方

何をいつ誰が載せるかは AGENTS.md の「Issue と PR の Artifacts」にある。
ここには、中身の組み立て方、形式ごとの制約、載せ方だけを書く。

## 中身を組み立てる

- 読み手が最初に知りたいことを冒頭で示す。
- 本文（Issue・PR）の見出しを指して補う。本文の文を写さない。
- 確かめたことと、確かめていないことを分ける。確かめていないことがあれば件数と内訳を書く。
- 根拠のリンクは commit の SHA で固定した URL にする（例：`https://github.com/hyt-sasaki/whyline/blob/<SHA>/src/main.ts#L10-L20`）。ブランチ名の URL は使わない。
- 関係（依存、境界、処理の流れ、前後の違い）が理解に関わるなら、図と具体例で示す。
- 日本語は yomiyasu と tsuzuri で整える。

### 名前ごとの型

- `verification`：冒頭に確かめた commit と、通った・通らなかった・未検証の件数。続けて、確かめたことごとに手順のコマンド、変更前の出力、変更後の出力、結果。項目の名前は PR 本文の「自動の検査のほかに確かめたこと」と同じにする。
- `walkthrough`：何を見せる動画か（1〜2 行）、動画や画像、見どころの時刻や場所。
- `plan`：進め方の手順、決めたこと（問い、比べた案、決めたことと理由）、まだ決めていないこと（何がそろえば決められるか）。
- `background`：なぜ要るか、今の仕組みの図、関係する REQ と定義ファイルへのリンク。

## `explainer`

### 目標

読み手が自然にじっくり読み込める。迷いを減らし、次の5つを満たす。

| 要因 | 満たしている形 | 欠けている例 |
| --- | --- | --- |
| 読む理由 | 最初の画面で、この変更がないと誰が何に困るかを実際の名前と値で示す | 変更がないと誰が困るか分からない |
| 続きを知りたくなる問い | 問いが先にあり、各節が筋書きの一部に答える | 部品の説明だけで、節どうしがつながらない |
| 迷わずに済む呼び名 | 同じものは同じ名前で呼び、初めて出る語はその場で説明する | 同じ処理を複数の名前で呼んでいる |
| 分かったという手応え | 答えを予想してから開く問いがあり、コードを読めば答えが決まる | 本文を見れば答えが書いてある |
| 信じられる根拠 | 図の要素や線からコミットで固定したコードへたどれ、未確認のことはそう分かる | 図から根拠に行けない |

### 構成

「結論と筋書き → 図 → 決めたこと → 問い」を基本にする。節の名前や数は固定しない。図は手書きのインライン SVG とし、何が何に働きかけ、どこで食い違うと困るか、変更の前後で何が変わるかを形と線で示す。描く相手はファイルに限らず、GitHub の ruleset や commit status、マージする管理者など、筋書きに出てくるものを含める。要素を並べただけで関係の読めない図にしない。根拠を確かめる順にコードへ案内する。判断に不要な範囲は必要に応じて示す。

変更の地図は `mise run deps:diff -- <base> <head> --json` をもとに描き、SVG に `data-deps-map`、照合する依存の線に JSON の ID で `data-from`・`data-to` と、`data-change`（`added`／`removed`／`unchanged`）を付ける。
同じ基点と変更後の commit を `mise run explainer:check -- <file> --deps <base> <head>` に渡し、地図と差分の食い違いを確かめる。

### 検査

1. `mise run explainer:check -- <file>` で幅 360px と 900px に描く。ページの横はみ出しと、SVG の文字が viewBox や文字を囲む図形からはみ出す箇所を表示して失敗にする。図形も確かめたい文字には `<text data-explainer-shape="図形のid">` を使う。指定がない文字も viewBox を検査し、四角形の中にあることが明らかな書き方なら、その図形も推定する。通常と SVG の文字サイズ 110% の両方で確かめる。
2. 経緯を知らない別のエージェントに `explainer` だけを渡す。5要因それぞれについて、読むのをやめたくなった箇所と意味が決まらなかった語を尋ねる。あわせて、文字を消しても、どこがつながり、何が変わったかを形から読み取れるか尋ねる。指摘と直したことを、その `explainer` を載せた PR のコメントに残す。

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
- 開閉は `<details>`、選択肢の答え合わせは CSS の `:checked` で作る。`~` で解説を表示できるよう、`<input id="q1-a">`、`<label for="q1-a">`、解説をこの順に同じ親の下に置く。選択肢の長さをそろえ、正解の位置を固定しない。不正解の解説からも答えを確かめるコードへリンクする。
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
