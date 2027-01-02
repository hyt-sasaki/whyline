# whyline

whyline は、エージェント主導の開発で「なぜ作るのか（Goal）」から Req を経てコードまでの線が切れないようにするためのキットです。
定義ファイルを CUE で書き、JSON-LD に書き出して SPARQL のルールで検査します。検査は小さな TypeScript CLI が行い、ローカルと CI で同じコマンドを使います。

## 作る前に、どうあるべきかを決める

はじめに決めたことがずれていれば、線が切れていなくても、ずれたものが最後までできあがります。whyline の検査では、このずれは見つかりません。

そこで、仕組みや手順を作る前に、ユーザーに何を約束し、何は約束しないかを決めます。たとえば、リリースの説明文を AI に書かせる前に、どんな変更でバージョンを上げ、何を変えないと約束するかを決めます。whyline では、それを[リリースとバージョン](docs/versioning.md)に書いています。

小さな直しでは省きます。使う場面と進め方は、スキル [whyline-decide](apm/.apm/skills/whyline-decide/SKILL.md) にあります。

いまは 1.0.0 より前で、定義ファイルの書き方も検査のルールもまだ変わります。番号の上げ方、互換性を守るもの、リリースの時期は[リリースとバージョン](docs/versioning.md)に書いています。

## 動作環境

- mise `2026.12.3` 以上（[公式のインストール手順](https://mise.jdx.dev/getting-started.html)）
- Node.js `>=24.2.0`（npm と一緒に mise で用意できます）
- 対応 OS は `linux` と `darwin`（macOS）のみ。Windows は非対応

## 新しいプロジェクトで使う

[最新の GitHub Release](https://github.com/hyt-sasaki/whyline/releases/latest) から、先頭の `v` を含むタグ名をコピーします。
[whyline-start](apm/.apm/skills/whyline-start/SKILL.md) に沿って、スキル、フック、CLI を同じバージョンで入れます。
続く手順で、最初の目的（GOAL）、要求（REQ）とその見出し（GROUP）を書いて検査します。
公開する場合は[公開リポジトリで使うときの手引き](docs/public-repositories.md)も確認してください。

## 新しいバージョンに更新する

1. いま使っているバージョンより新しいものの「更新するときに直すこと」を、古い順に読みます。バージョンの一覧は [Release のページ](https://github.com/hyt-sasaki/whyline/releases) にあります。番号の見方は[リリースとバージョン](docs/versioning.md)にあります。
2. `mise.toml` の `github:hyt-sasaki/whyline` の `version` を、新しいバージョン（先頭の `v` は付けない）に書き換えます。プロジェクトのルートで次を実行し、スキル、フック、`AGENTS.md` の約束も同じバージョンにします。`<タグ>` は、先頭の `v` を含むタグ名に置き換えます。

   ```sh
   mise install
   mise exec -- apm install "hyt-sasaki/whyline/apm#<タグ>" --target claude,codex
   mise exec -- apm compile
   mise exec -- apm install
   ```

   v0.3.x か、それより前のバージョンから上げるときは、手順が違います。v0.4.0 の「更新するときに直すこと」を先に読んでください。

3. 手順 1 で読んだとおりに直します。
4. `mise exec -- whyline check` と `mise exec -- whyline test` を実行し、違反が出たら `fix` の案内に従って直します。

うまく動かないときは、手順 2 を前のバージョンでもう一度実行し、手順 3 と 4 で直した所も元に戻します。

## whyline 自体を開発する

```sh
mise run setup      # mise.lock のツールと package-lock.json の依存を入れる
mise run check      # cue vet、ルール検査、fixture テスト、型検査
```

開発中の whyline を試すには、whyline 自身のリポジトリのルートで `mise run sandbox --keep` を実行します。
表示されたパスに、手元の CLI を入れて `whyline init` を実行した一時リポジトリが残ります。

whyline 自身のコードは MIT ライセンスです。全文は [`LICENSE`](LICENSE) にあります。

## 開発用のスキル

`.claude/skills/` と `.agents/skills/` には、whyline を開発するエージェントが使う第三者のスキルを置いています。
どのスキルのどのバージョンを使うかは `apm.yml` と `apm.lock.yaml` に書いてあり、ファイルは APM で取得したものをそのまま置いています。
これらのスキルは、whyline が配布するキットには含めません。

各スキルの著作権はその作者にあります。ライセンスの全文はそれぞれのフォルダにある `LICENSE` などのファイルにあります。
上の MIT ライセンスは whyline 自身のコードについてのもので、これらのスキルには及びません。
