# whyline

whyline は、エージェント主導の開発で「なぜ作るのか（Goal）」から Spec・Req・Task を経てコードまでの線が切れないようにするためのキットです。
台帳を CUE で書き、JSON-LD に書き出して SPARQL のルールで検査します。検査は小さな TypeScript CLI が行い、ローカルと CI で同じコマンドを使います。

状態: 立ち上げ中（スキーマもルールもまだ変わります）

## 使い方

```sh
mise install        # node / cue / aube を mise.lock どおりに入れる
npm ci              # oxigraph と typescript を package-lock.json どおりに入れる
mise run check      # cue vet、ルール検査、fixture テスト、型検査
```

ライセンスは未定です。
