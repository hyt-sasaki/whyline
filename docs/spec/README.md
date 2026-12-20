# whyline の仕様と設計

whyline で作るものについて、なぜその形にしたかと、まだ作っていない部分の設計を書いた文書です。

この文書は一時的に置いているもので、正本は定義ファイルと Issue です。段階ごとに、その段階の GOAL が active になり、設計を REQ・DEC・Issue に移し終えたら、その部分を消します。消す作業は [#77](https://github.com/hyt-sasaki/whyline/issues/77) で進めます。

- [仕様（最初の段階）](spec-first.md)
- [仕様（2 段階目以降）](spec-later.md)
- [設計（最初の段階）](design-first.md)
- [設計（2 段階目以降）](design-later.md)

定義は[目的](../../ledger/goals.cue)、[要求](../../ledger/specs.cue)、[決定](../../ledger/decisions.cue)を参照してください。段階の順番と入口の条件は各 GOAL の `after` と `entry`、作り終えた部分の振る舞いはコードと検査が正本です。ここに残る計画や試作の記録が正本と食い違うときは、正本に従います。

実際に作る順番は、段階ごとの Issue の依存で決めます。[設計（最初の段階）](design-first.md)の「実装の順序」にある 11 段は、部品どうしの依存の説明です。

書き出すときに、古い呼び名を今の呼び名にそろえました（`harness` → `whyline`、`just` → `mise run`、番人 → `whyline guard`、照会 → クエリ、道具 → ツール、実行役 → 実行スクリプト、台帳 → 定義ファイル、M1〜M6 → 段階の名前か GOAL の ID）。グラフの IRI の `urn:harness:` は、コードがそのまま使っているので変えていません。
