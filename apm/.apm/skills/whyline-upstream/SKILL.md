---
name: whyline-upstream
description: 作りたいものを GOAL・GROUP・REQ・SPEC と Decision に整理し、検査の PR を出すときに使う。
---

# 作りたいものを要件・仕様・決定に整理して検査の PR を出す

1. 誰が何をできるようにしたいかを開発者に聞き、`ledger/` の定義ファイルで関連する ID と、今回変える範囲を確認する。
   どうあるべきかがまだ決まっていなければ、先に [whyline-decide](../whyline-decide/SKILL.md) の「使うとき」に当たるかを見る。
2. `mise where github:hyt-sasaki/whyline` が出すフォルダーの `ledger/schema.cue` を参照し、目的と達成の目安を GOAL に、要件（REQ）を束ねる見出しを GROUP の `title` に書く。
   要件の文から読み取れない使われ方（誰が、どんな環境で、何を見て使うか）を GOAL の `usage` に 4 件まで、次に増えるものと増やさないものを、それを作る予定の GOAL の `direction` に 3 件まで書く。
   案は定義ファイル、Issue、開発者の発言から作り、1 件ごとに出どころを `source` に書く。開発者には違う所だけを直してもらい、確認を受けたものにだけ `confirmed: true` を付ける。
   一緒に聞く質問は、答えによって設計が変わるものだけを 3 つまでにする。
   速さと保守性のように、どの性質を優先するかで設計が変わるのに、特性（Characteristic）が定義ファイルにないときや、GOAL を変えたときは、[whyline-characteristics](../whyline-characteristics/SKILL.md) の手順で開発者と決める。
3. 操作や入力、外から観測できる結果と確認方法を REQ に書き、REQ の `goal` に GOAL の ID を入れる。
   GROUP の `reqs` に、その見出しで束ねる REQ の ID を並べる。
4. 要件の文だけでは決まらない場面ごとに、期待する結果を仕様（SPEC）に書き、`serves` に対象の REQ の ID を並べる。
   結果がまだ決まっていなければ、SPEC に `mark: "undecided"` と書き、`issue` に結果を決める Issue の番号を入れる。
5. 選んだ案と理由、戻しやすさ（`reversibility`）、見直し条件（`revisit_if`）を Decision に書き、`depends_on` で対象の REQ か SPEC を指す。
   REQ と SPEC のそれぞれに、理由を書いた Decision が 1 件以上要る。
6. 開発者と合意した受け入れテストを用意し、未実装の REQ か SPEC ごとに実装待ちの印を `ledger/pending/` に置く。
   [whyline-change](../whyline-change/SKILL.md) の手順にある `<REQ の ID>` には、対象の REQ か SPEC の ID を使う。
   フォルダーどうしの依存の向きや、分岐の多さを検査で守りたいときは、`apm_modules/hyt-sasaki/whyline/apm/config/layers/example.test.ts` をサンプルにする。入れ方はファイルの先頭に書いてある。使うかどうかは開発者が決める。
7. `mise run check` を実行し、`whyline check` の違反は `message` と `fix` を読んで対応する。
8. 検査が通ったら、変えた定義の ID と確認方法を添えて検査の PR を出し、開発者に URL を伝える。
