---
name: issue-pr-artifacts
description: whyline の Issue や PR に必要な Artifacts を決め、作成・掲載・更新するときと、レビューで資料を確かめるときに使う。
---

# Issue と PR の Artifacts

Issue の本文には着手の判断に必要なことを書く。PR の本文には何をなぜ変えるかとマージの判断を書く。
手元で確かめたことは `explainer` にだけ記録する。通らなかったことや未検証のことは本文のマージの判断にも残す。
Artifacts には本文だけでは伝わりにくい図、変更前後の比較、実際の出力、動画を置く。

## PR に載せるもの

PR を出す前に `mise run artifacts:needed -- <PR 本文のファイル>` で、必須の Artifacts の名前を確かめる。
PR の Artifacts は head にひも付け、push のたびに必要なものを同じ名前で載せ直す。

- `explainer`（HTML）で変更を説明し、手元で確かめたことを示す。下の「`explainer`」の構成と検査に従う。
- 信頼できる 2 つの commit を `mise run output:diff -- <base> <head>` で比べて違いの一覧を `explainer` に載せ、レビューでは違いごとに、どの REQ による変化か、まだ決めていない変化かを答える。
- 文書だけの PR で「変わらない」だけを選ぶと、`artifacts:needed` は何も求めない。その場合も手元で確かめたことがあれば `explainer` を作る。
- 操作や時間の流れを見せる場合は、動画や画像を `walkthrough`（Markdown）に添付する。何を見せるかを 1〜2 行で書き、見どころの時刻や場所を添える。

## Issue に載せるもの

Issue を立てた担当が載せる。計画が変わったら同じ名前で載せ直す。

- `plan`（plan）には実行の手順、決めたこと（問い、比べた案、選んだ案と理由）、まだ決めていないこと（何がそろえば決められるか）を書く。Issue の本文にある対象の REQ、やってよい範囲、終わりの条件は写さない。
- 必要な理由や今の仕組みが本文の数行で伝わらないときは、`background`（HTML）に図で示す。関係する REQ と定義ファイルへのリンクを添える。

## レビューで確かめること

検査の担当はレビューの最初に、`artifacts:needed` の結果と PR の head にひも付いた Artifacts を突き合わせ、足りなければ指摘する。
Artifacts が本文と食い違っていないかも見る。
文書だけで「変わらない」を選んだ PR でも、手元で確かめたことがあれば `explainer` に記録があるかを見る。
`explainer` の問いにはコードだけを見て答え、説明の答えと合わなければ指摘する。

## 中身を組み立てる

- 読み手が最初に知りたいことを冒頭で示す。
- 本文（Issue・PR）のどの見出しを補うのかを示す。
- 確かめたことと、確かめていないことを分ける。確かめていないことがあれば件数と内訳を書く。
- 根拠のリンクは commit の SHA で固定した URL にする（例：`https://github.com/hyt-sasaki/whyline/blob/<SHA>/src/main.ts#L10-L20`）。ブランチ名の URL は使わない。
- 関係（依存、境界、処理の流れ、前後の違い）が理解に関わるなら、図と具体例で示す。
- 日本語は yomiyasu と tsuzuri のスキルを呼び出して整える（AGENTS.md と重なるが、資料を書くときに必ず呼び出すために残す）。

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

「結論と筋書き → 図 → 決めたこと → 問い」を基本にし、「確かめたこと」の節を加える。それ以外の節の名前や数は固定しない。
文書だけの PR では結論と「確かめたこと」だけでよい。図と問いは変更を理解するのに必要なときだけ足す。

`explainer` の図の形、文章の量、見た目は `naruhodo` スキルに従う。
決まりが食い違うときは `naruhodo` より `issue-pr-artifacts` を優先する。
PR に載せる `explainer` は HTML 1 ファイルにまとめ、補足は `<details>` に入れる。

画面が変わる PR では変更後の実際の画面を、出力が変わる PR では変更前後の実際の出力を最初の図に使う。
[PR #188](https://github.com/hyt-sasaki/whyline/pull/188) ではロードマップのページを作ったが、`explainer` にその画面を載せなかった。

根拠を確かめる順にコードへ案内する。判断に不要な範囲は必要に応じて示す。

変更の地図は `mise run deps:diff -- <base> <head> --json` をもとに描き、SVG に `data-deps-map`、照合する依存の線に JSON の ID で `data-from`・`data-to` と、`data-change`（`added`／`removed`／`unchanged`）を付ける。
同じ基点と変更後の commit を `mise run explainer:check -- <file> --deps <base> <head>` に渡し、地図と差分の食い違いを確かめる。

### 確かめたこと

- 最初の画面で「確かめたこと」の見出しより前に「未検証 N 件」とその内容を折りたたまずに書く。0 件でも「未検証 0 件」と書く。通らなかったことがあれば同じ所に書く。
- 見出し「確かめたこと」の節に、確かめた commit（最新の head）と、`pr-writing` の「確認の記録」の 4 点を 1 件ずつ書く。追加の確認がなければ「なし」と理由を書く。
- 実行したコマンドと実際の出力は `<details>` で折りたたみ、`<`・`>`・`&` をエスケープする。長い行は `pre` に `overflow-x: auto` を指定してその中で横に送れるようにする。図で見せた出力は繰り返さない。

### 検査

1. `mise run explainer:check -- <file>` で幅 360px と 900px に描く。「確かめたこと」の見出しとその前の未検証の件数を確かめ、`<details>` をすべて開く。ページの横はみ出しと、SVG の文字が viewBox や文字を囲む図形からはみ出す箇所を表示して失敗にする。図形も確かめたい文字には `<text data-explainer-shape="図形のid">` を使う。指定がない文字も viewBox を検査し、四角形の中にあることが明らかな書き方なら、その図形も推定する。通常と SVG の文字サイズ 110% の両方で確かめる。
2. 経緯を知らない別のエージェントに `explainer` だけを渡す。5要因それぞれについて、読むのをやめたくなった箇所と意味が決まらなかった語を尋ねる。あわせて、文字を消しても、どこがつながり、何が変わったかを形から読み取れるか尋ねる。指摘と直したことを、その `explainer` を載せた PR のコメントに残す。 <!-- RULE-n6d2 -->

## 形式を選ぶ

- Markdown：出力やコマンドの手順、画像と動画の添付。スマホでも読みやすい。迷ったらこれにする。
- HTML：図、前後の比較、理解を確かめる問い。画像や動画は添付できない。
- Issue だけで使えるもの：`plan`（中身は Markdown）と、公開されているページへのリンク。
- 種類（Markdown と HTML）は後から変えられない。同じ名前で別の種類を載せると失敗する。

## HTML で守ること

GitHub は HTML を sandbox 付きの iframe で描く。公式の文書には制約が書かれていないので、ここに挙げるのは利用者の報告による（2026-12 時点）。
実際の表示と違っていたら、この節を直す。

- `<script>` は動かない。外部の画像、CSS、フォント、CDN は読み込まれず、通信もできない。1 つのファイルで完結させ、CSS は `<style>` に書く。
- SVG を使うときは HTML に直接埋め込む。Mermaid は CDN から読めないので、作るときに SVG に変換して埋め込む。
- 画像は `data:` URL で埋め込む。
  2026 年 12 月の確認では、GitHub が `<picture>` と `srcset` を使った HTML の投稿を拒否した。
  `<img>` 2 枚を CSS の `display` で切り替えると投稿できた。
  画像を `data:` URL で埋め込んだ約 25 万字の HTML も投稿できた。
- 開閉は `<details>`、選択肢の答え合わせは CSS の `:checked` で作る。`value` 属性は GitHub に載らないので、選択肢は `id` で見分ける。`~` で解説を表示できるよう、`<input id="q1-a">`、`<label for="q1-a">`、解説をこの順に同じ親の下に置く。選択肢の長さをそろえ、正解の位置を固定しない。不正解の解説からも答えを確かめるコードへリンクする。
- `<meta name="viewport" content="width=device-width">` を入れ、幅 360px でも横にはみ出さないようにする。
- 文字コードは UTF-8。
- `http://` または `https://` から次の空白までを UTF-8 で 150 バイト以内にする。閉じかっこの後に続く文も数えるので、リンクの後ろに空白を入れる。commit へのリンクには 7 桁の SHA を使う。画像の `data:` URL は対象外。

## 動画と画像

- Markdown の artifact に `--attach` で添付する。HTML には添付できない。
- 画像は PNG・JPEG・GIF・WebP・SVG で 10MB まで。動画は MP4・MOV・WebM で 100MB まで。プランによっては上限がもっと低い。
- 本文の中で `./media/after.mp4` のように参照し、同じパスを `--attach` に渡す。画像の代替テキストはパスの後ろに `#` を付けて書く。
- コマンドの振る舞いは録画よりも変更前後の出力をコードブロックで並べるほうが読みやすい。動画は操作の手順や時間の流れが要るときに使う。

## 名前

- 上の PR と Issue の欄で決めた名前を使う。載せ直すと前の内容はバージョンの履歴に残る。
- 名前には ASCII の英小文字とハイフンを使う。日本語の名前は弾かれたという報告がある。
- 数字だけの名前は番号として扱われるので使わない。

## 載せる

前提：`gh` が認証済みで、リポジトリに書き込める。
PR には `gh extension install github/gh-pr-artifact` で入れる拡張を、Issue には gh 2.103.0 以降の `gh issue artifact` を使う。どちらも `gh api` の REST でもできる。

`gh pr-artifact publish` で資料を直接載せるときだけ、PR の head と手元の HEAD が同じかを次のコマンドで確かめる。違えば PR の head で資料を作り直す。

```sh
test "$(gh api repos/hyt-sasaki/whyline/pulls/<PR番号> --jq .head.sha)" = "$(git rev-parse HEAD)"
```

PR に載せる。

```sh
# Markdown。動画や画像を添付する
gh pr-artifact publish <PR番号> --name walkthrough --body-file walkthrough.md \
  --attach ./media/after.mp4 --commit "$(git rev-parse HEAD)"

# 説明資料は手元で検査してから、通った印と一緒に載せる
mise run artifacts:put -- <PR番号> explainer explainer.html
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
