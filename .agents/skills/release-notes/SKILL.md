---
name: release-notes
description: whyline のバージョンを上げる PR で、番号を決め、リリースの説明文（docs/releases/）を書く・試す・レビューするときと、公開した説明文を直すときに使う。
---

# リリースの説明文

`docs/releases/v<バージョン>.md` に書く。公開の処理が、同じ文を GitHub の Release のページに載せる。
読み手は、whyline を自分のリポジトリに入れている人と、いつ何が変わったかを後から振り返る人。開発の経緯は知らない。
いつ出すか、メジャー・マイナー・パッチのどれを上げるか、何を守るかは [リリースとバージョン](../../../docs/versioning.md) に従う。ここには写さない。

## 1. 前のバージョンからの変更を並べる

```bash
git fetch origin main --tags
prev=$(git describe --tags --abbrev=0 --match 'v*' origin/main)
mise exec -- cue export ledger/paths.cue -e kinds | jq -r 'to_entries[] | select(.value == "product").key' |
  xargs git log --first-parent --stat --format='%n%s%n%b' "$prev"..origin/main -- package.json
git diff "$prev" origin/main -- src/template apm rules ledger/schema.cue package.json   # 直しが要るかに関わる所は、最後の形も見る
```

最初に並ぶのは、利用者に配るファイルが変わった PR だけ。1 件ずつ本文（`gh api repos/hyt-sasaki/whyline/pulls/<番号> --jq .body`）と差分を読み、使う人に見える変化があるかを決める。タイトルだけで決めない。

- 載せる：コマンドの結果や表示、待ち時間、違反になる条件、定義ファイルの書き方、フックの動き、スキルの手順、必要な環境が変わった。
- 載せない：中の整理、意味の変わらない言い換え、このバージョンの中で入って直った不具合、まだ作っている途中の機能。
- 1 つの変化を何本かの PR に分けていたら、1 項目にまとめてリンクを並べる。

## 2. 番号を決めて書く

載せる変更を 1 件ずつ「互換性を守るもの」と照らし、「更新するときに直すこと」に入るかを先に決める。番号はその結果で決まる。決めた番号は `package.json`、`package-lock.json`、`apm/apm.yml` に書く。

```markdown
<今回終わった親 Issue で、使う人ができるようになったことを 1〜2 文で。直しだけのリリースなら、何を直したか>

## 更新するときに直すこと

- <どう書いていた人が、何を、どう直すか>（[#545](https://github.com/hyt-sasaki/whyline/pull/545)）

## できるようになったこと

## 直した不具合

更新のしかたは [README](https://github.com/hyt-sasaki/whyline/blob/v<バージョン>/README.md#新しいバージョンに更新する) にあります。
```

- 「更新するときに直すこと」は消さない。なければ「ありません」と書く。
- `apm/.apm/hooks/*.json` が変わっていたら、Codex の `/hooks` でもう一度信頼する操作を「更新するときに直すこと」に書く。
- `whyline init` が作るファイルと `whyline-start` の手順の変更は、すでに使っている人には届かない。入れないと動かなくなるものは「更新するときに直すこと」に、任意のものはその項目の中に、何をすればよいかを書く。
- 1 項目は 2 文まで。使う人の場面と、変わったあとの動きを書く。利用者が書くか目にする名前だけを使う。2 文で足りない作業は、その下に番号付きの手順で書く。
- ほかの 2 つの見出しは、書くことがなければ消す。速くなった変更は「直した不具合」に入れる。
- リンクは絶対 URL にし、リポジトリのファイルへのリンクにはこのバージョンのタグを入れる。相対リンクと `#545` だけの書き方は、ファイルか Release のページのどちらかでリンクにならない。

## 3. 前のバージョンから更新して試す

前のバージョンの作業コピーで `mise run sandbox --keep` を動かすと、そのバージョンの CLI を入れたリポジトリができる。スキルとフックは入っていないので、前のタグを指定して `apm install` で入れる。

1. そのリポジトリに、「更新するときに直すこと」の書き方を 1 つずつ入れ、`whyline check` と `whyline test` が通ることを確かめる。
2. CLI は新しいバージョンを `npm pack` で作って入れ直し、スキルとフックは push したコミットの SHA を指定して入れ直す。説明文に書いた手順だけで、また通ることを確かめる。任意の手順も動かす。通らなければ、足りない手順を説明文に足す。
3. ほかの親 Issue の途中の変更を確かめる。次のコマンドで、開いている親 Issue と、終わった子の数を並べる。途中の機能を使わなければ結果が変わらず、手順書と説明文で案内していなければ出してよい。そうでなければ、終わるまで待つか、外してから出す。

```bash
gh api 'repos/hyt-sasaki/whyline/issues?state=open&per_page=100' --jq '.[] | select((.sub_issues_summary.total // 0) > 0) | "#\(.number) \(.sub_issues_summary.completed)/\(.sub_issues_summary.total) \(.title)"'
```

## 4. PR に出す

- 「マージしてよいか」に、マージすると公開されることと、説明文のファイルへのリンクを書く。
- 「動いた証拠」に、3 で試した結果を書く。試せなかった項目（Codex でフックを信頼し直す操作など）も書く。
- 折りたたみの中に、1 で並んだのに載せなかった PR の番号と理由を 1 行ずつ書く。
- レビューでは 1 のコマンドを動かし、どの PR も説明文か「載せなかった PR」にあるかを照合する。
- マージを頼む直前に 1 をもう一度動かし、増えた PR を足す。

## 公開したあとに直す

ファイルを PR で直し、マージされたら `gh release edit <タグ> --notes-file docs/releases/<タグ>.md` で Release のページにも同じ文を載せる。
使わないほうがよいバージョンは、説明文の先頭に理由と代わりのバージョンを書き、Release の題名も `--title "<タグ>（使わないでください）"` に変える。
