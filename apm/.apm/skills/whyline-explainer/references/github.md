# 解説を GitHub に載せる

PR の画面の Artifacts 欄に、HTML のまま載せる。

## HTML で守ること

GitHub は HTML を sandbox 付きの iframe で描く。公式の文書には制約が書かれていないので、ここに挙げるのは実際に載せて分かったことと、利用者の報告による（2026 年 12 月の時点）。

- `<script>` は動かない。外部の画像、CSS、フォントは読み込まれず、通信もできない。1 つのファイルで完結させ、CSS は `<style>` に書く。
- SVG は HTML に直接埋め込む。Mermaid の図は、作るときに SVG に変換して埋め込む。
- 画像は `data:` URL で埋め込む。`<picture>` と `srcset` を使うと、投稿を拒否される。
- 開閉は `<details>` で作る。選択肢は `value` 属性を使わず、`id` と CSS の `:checked` で見分ける。
- `<meta name="viewport" content="width=device-width">` を入れ、幅 360px でも横にはみ出さないようにする。
- 文字コードは UTF-8。
- `http://` または `https://` から次の空白までを、UTF-8 で 150 バイト以内にする。閉じかっこの後に続く文も数えるので、リンクの後ろに空白を入れる。コミットへのリンクには 7 桁の SHA を使う。画像の `data:` URL は対象外。

## 載せる

`gh` が認証済みで、リポジトリに書き込めることが前提。初めて使うときは、拡張を `gh extension install github/gh-pr-artifact` で入れてよいかを開発者に聞く。

1. PR の head と手元の HEAD が同じかを確かめる。違えば、PR の head で解説を作り直す。

   ```sh
   test "$(gh api 'repos/{owner}/{repo}/pulls/<PR番号>' --jq .head.sha)" = "$(git rev-parse HEAD)"
   ```

2. 検査を通してから載せる。

   ```sh
   gh pr-artifact publish <PR番号> --name explainer --body-file explainer.html --commit "$(git rev-parse HEAD)"
   ```

3. Artifacts 欄を開き、表示を確かめる。

解説は PR の head にひも付く。push したら作り直し、同じ名前で載せ直す。前の内容はバージョンの履歴に残る。種類（HTML と Markdown）はあとから変えられない。
名前には ASCII の英小文字とハイフンを使う。
