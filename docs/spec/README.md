# whyline の仕様と設計

whyline で作るものについて、なぜその形にしたかと、まだ作っていない部分の設計を書いた文書です。

この文書は一時的に置いているもので、正本は定義ファイルと Issue です。段階ごとに、その段階の GOAL が active になり、設計を REQ・DEC・Issue に移し終えたら、その部分を消します。消す作業は [#77](https://github.com/hyt-sasaki/whyline/issues/77) で進めます。

- [仕様（最初の段階）](spec-first.md)
- [仕様（2 段階目以降）](spec-later.md)
- [設計（最初の段階）](design-first.md)
- [設計（2 段階目以降）](design-later.md)

GOAL・SPEC・REQ・DEC の中身は定義ファイル（`ledger/*.cue`）にだけ書きます。この文書には、参照する ID と、目次用の短い見出しだけを置きます。食い違うときは定義ファイルに合わせます。段階の順番と入口の条件は、各 GOAL の `after` と `entry` にあります。作り終えた部分については、コードと定義ファイルと検査が正本です。

実際に作る順番は、段階ごとの Issue の依存で決めます。[設計（最初の段階）](design-first.md)の「実装の順序」にある 11 段は、部品どうしの依存の説明です。

書き出すときに、古い呼び名を今の呼び名にそろえました（`harness` → `whyline`、`just` → `mise run`、番人 → `whyline guard`、照会 → クエリ、道具 → ツール、実行役 → 実行スクリプト、台帳 → 定義ファイル、M1〜M6 → 段階の名前か GOAL の ID）。グラフの IRI の `urn:harness:` は、コードがそのまま使っているので変えていません。
