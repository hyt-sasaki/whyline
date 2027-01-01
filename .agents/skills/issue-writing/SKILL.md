---
name: issue-writing
description: whyline の Issue のタイトルと本文を書くとき、優先の印（priority:high）を付けるか外すかを決めるときに使う。
---

# Issue の書き方

タイトルの付け方、本文の検査、投稿後の読み戻しは、「[Issue と PR に共通する書き方](references/common.md)」に従う。

## Issue の本文

対象の REQ、やってよい範囲、終わりの条件を書く。GOAL の開始や REQ の変更では次の欄も加える。依存は Issue の blocked by で表す。
定義ファイルにある REQ の中身と、`AGENTS.md` にある全作業に共通の終わりの条件は写さない。

「やってよい範囲」の 2 か所以上に、同じ値や取り決めをそろえて書くことになるなら、[tidy-first](../tidy-first/SKILL.md) の順に、先に直すかと、弱い形に移せるかを決め、直したあとの形を範囲に書く。移さないなら、[結合のバランス](../design-viewpoints/viewpoints/VIEW-8q3d.coupling-balance.md) の「弱められない」と「作りすぎ」のどちらに当てはまるかを書く。
#441 は、配布ファイルの置き場所 `vendor/` を手順書と `paths.cue` の両方に書く計画だったが、そろえる場所が 2 つになることに触れなかった。そのとおりに作った #463 は、レビューの最後で直すことになった。

### 計画で影響する REQ と決定を調べる

GOAL を始めるときと、REQ を変える Issue を書くときは、直近の[点検](../design-viewpoints/milestone-review.md) Issue の Artifacts から[機能の独立](../design-viewpoints/viewpoints/VIEW-p4k7.functional-independence.md)の表 1 を引く。
対象の REQ の行から関わる決定を探し、その列を縦に読んで同じ決定が影響するほかの REQ も拾う。
[GOAL の開始・REQ の変更](../../../.github/ISSUE_TEMPLATE/planning.yml)の型で作業の Issue を立て、「影響する REQ と決定」に REQ の ID、表 1 の決定の ID と名前、何が変わるか、参照した点検 Issue を書く。
表や該当する行がないときや `?` があるときは、定義ファイルとコードから分かる範囲を書き、未確認の点と理由を添える。
