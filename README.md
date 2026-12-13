# whyline

whyline は、エージェント主導の開発で「なぜ作るのか（Goal）」から Spec・Req・Task を経てコードまでの線が切れないようにするためのキットです。
定義ファイルを CUE で書き、JSON-LD に書き出して SPARQL のルールで検査します。検査は小さな TypeScript CLI が行い、ローカルと CI で同じコマンドを使います。

状態: 立ち上げ中（スキーマもルールもまだ変わります）

## 使い方

```sh
mise install        # node / cue / aube を mise.lock どおりに入れる
npm ci              # oxigraph と typescript を package-lock.json どおりに入れる
mise run check      # cue vet、ルール検査、fixture テスト、型検査
```

ライセンスは未定です。

## 開発用のスキル

`.claude/skills/` と `.agents/skills/` には、whyline を開発するエージェントが使う第三者のスキルを置いています。
どのスキルのどのバージョンを使うかは `apm.yml` と `apm.lock.yaml` に書いてあり、ファイルは APM で取得したものをそのまま置いています。
これらのスキルは、whyline が配布するキットには含めません。

各スキルの著作権はその作者にあります。ライセンスの全文はそれぞれのフォルダにある `LICENSE` などのファイルにあります。
上の「ライセンスは未定です」は whyline 自身のコードについての記述で、これらのスキルには及びません。
