# whyline の仕様と設計

whyline で作るものの仕様と設計です。2026-12-14 時点の内容を Markdown にしました。

- [仕様（最初の段階）](spec-first.md)：GOAL-9bj3 の REQ 33 件
- [仕様（2 段階目以降）](spec-later.md)：GOAL-m483 から GOAL-hnsk までの REQ 49 件
- [設計（最初の段階）](design-first.md)
- [設計（2 段階目以降）](design-later.md)

GOAL・SPEC・REQ・DEC の正本は定義ファイル（`ledger/*.cue`）です。この文書と食い違うときは定義ファイルに合わせます。段階の順番と入口の条件は、各 GOAL の `after` と `entry` にあります。

実際に作る順番は、段階ごとの Issue の依存で決めます。[設計（最初の段階）](design-first.md)の「実装の順序」にある 11 段は、部品どうしの依存の説明です。

書き出すときに、古い呼び名を今の呼び名にそろえました（`harness` → `whyline`、`just` → `mise run`、番人 → `whyline guard`、照会 → クエリ、道具 → ツール、実行役 → 実行スクリプト、台帳 → 定義ファイル、M1〜M6 → 段階の名前か GOAL の ID）。グラフの IRI の `urn:harness:` は、コードがそのまま使っているので変えていません。
