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

## 同梱している第三者のスキル

`.claude/skills/` と `.agents/skills/` には、whyline を開発するエージェントが使うスキルを置いています。
yomiyasu と tsuzuri は日本語の文書を書くとき、ponytail は `src/` を実装するときに使います。
APM（`apm.yml`、`apm.lock.yaml`）で取得したものをそのまま置いていて、whyline が配布するキットには含めません。

| スキル | 取得元 | 版 | ライセンス |
| --- | --- | --- | --- |
| yomiyasu | [nanaism/yomiyasu](https://github.com/nanaism/yomiyasu) | v3.4.1 | MIT（Unicode のデータは Unicode License V3） |
| tsuzuri | [MaryCache/tsuzuri](https://github.com/MaryCache/tsuzuri) | v1.1.2 | MIT |
| ponytail | [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) | v5.4.0 | MIT |

著作権は各スキルの作者にあります。ライセンスの全文は、それぞれのフォルダの `LICENSE` と `UNICODE-LICENSE.txt` にあります。
上の「ライセンスは未定です」は whyline 自身のコードについての記述で、これらのスキルには及びません。
