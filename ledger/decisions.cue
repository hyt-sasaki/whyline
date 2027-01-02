package ledger

nodes: "DEC-cn3m": {
	kind:          "Decision"
	title:         "要件の型名は #Req、ID は REQ- にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "ボードは #Criterion、アーキテクチャの文書は REQ と呼んでいて、同じものに名前が 2 つあった。仕様は別の種類で、型名は #Spec、ID は SPEC- にする（DEC-n5tq、DEC-w3nd）"
}

nodes: "DEC-t7ys": {
	kind:          "Decision"
	title:         "仕様と設計はボード全体を先に書き、段階は作る順番だけを決める。最初の段階は 3 層の骨格と既製の検査まで"
	status:        "superseded"
	reversibility: "easy"
	why:           "作るものは 82 件の REQ すべてで、段階ごとに仕様を書き足すと後の段階で作り直しになりやすい。段階で分けるのは作る順番だけにする"
}

nodes: "DEC-51z1": {
	kind:          "Decision"
	title:         "規則と受け入れテストはファイル名の先頭に REQ か SPEC の ID を持ち、グラフに加えるときは中身を解析しない"
	status:        "agreed"
	reversibility: "costly"
	why:           "テストと規則はコードが正本で、グラフには受け入れテストだけを、毎回ファイル名から抽出して加える。中身を解析しなければ抽出が単純で速い。戻すとファイル名の付け方がすべて変わる"
}

nodes: "DEC-d2a0": {
	kind:          "Decision"
	title:         "先に入れた検査が実装待ちかどうかは、開いている Task の pending から導出する"
	status:        "superseded"
	reversibility: "easy"
	why:           "テスト側に印を付ける方式だと、実装の PR が検査側のファイルを触ることになる"
}

nodes: "DEC-ey9c": {
	kind:          "Decision"
	title:         "権限フラグは、ツールのカテゴリーごとに 1 か所で決め、package.json には書かない"
	status:        "agreed"
	reversibility: "easy"
	why:           "宣言が 1 か所になり、package.json との食い違いが起きない。配布するフックは入口（src/main.ts）を通らずにツールを起動するが、同じ宣言（src/kernel/permissions.json）を読む"
}

nodes: "DEC-2236": {
	kind:          "Decision"
	title:         "配布するファイルは JavaScript に変換し、whyline 自身のリポジトリ内ではビルドしない"
	status:        "agreed"
	reversibility: "easy"
	why:           "mise で入れると node_modules の外に置かれるので .ts のままでも動くが、起動のたびに変換するぶん遅い（whyline check で 232 ms、変換しておくと 195 ms）。whyline 自身のリポジトリ内では、ビルドなしで .ts を動かす"
}

nodes: "DEC-3cs0": {
	kind:          "Decision"
	title:         "lint・依存・型・mise・CI の設定は npm パッケージに置き、雛形は読み込むだけにする"
	status:        "superseded"
	reversibility: "costly"
	why:           "コピーすると製品ごとに規則が古びる。戻すと製品側の全ファイルに手が入る"
}

nodes: "DEC-wqjw": {
	kind:          "Decision"
	title:         "後の段階は planned の GOAL として定義ファイルに入れ、見送るには DEC を必須にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "計画が文書だけにあると、最初のリリースの後に読まれなくなる"
}

nodes: "DEC-jgwv": {
	kind:          "Decision"
	title:         "GOAL-4k7m（エージェント試行の受け入れ検査）を dropped にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "定義ファイルの 2 段階目が仕様の 2 段階目（GOAL-m483 状態遷移を宣言して検査できる）と食い違っていた。ID は使い回さないので、GOAL-4k7m は dropped にして仕様の 6 つの GOAL に合わせる"
}

nodes: "DEC-7h2q": {
	kind:          "Decision"
	title:         "終了コード 2 は一覧を SPEC-fk92、条件を SPEC-zdez が持つ"
	status:        "agreed"
	reversibility: "easy"
	why:           "終了コード 2 の番号と条件が SPEC-fk92 と SPEC-zdez の両方に書かれ、受け入れテストも両方にあった。ledger/AGENTS.md の「REQ の書き方」に沿い、終了コードの一覧と出力の形は同じ理由（CLI の出力の約束）で変わるので fk92 にまとめ、zdez は条件だけを書いて「SPEC-fk92 の 2」と参照する。テストの持ち主をはっきりさせるための書き換えで、振る舞いは変えない。"
	depends_on: ["SPEC-fk92", "SPEC-zdez"]
}

nodes: "DEC-q4wm": {
	kind:          "Decision"
	title:         "cue vet が定義ファイルの誤りを示さずに失敗したときも評価できないにする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。いまの実装もこの場合は評価できないを返すが、REQ にもテストにもなかったので、cue の失敗をすべて違反にする変更をどのテストも捕まえなかった（公理的設計の PoC）。内部エラーを違反と取り違えると、定義ファイルが正しいのに直せと言われるので、SPEC-zdez に書いてテストで守る。"
	depends_on: ["SPEC-zdez"]
}

nodes: "DEC-dfz1": {
	kind:          "Decision"
	title:         "Node.js が古いときは、whyline が自分で確認して理由を示し、編集は止めない"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。古い Node.js では、whyline check が原因の分からないエラーで落ち、whyline guard は何も知らせずに終わるバージョンもある。編集の守りが働いていないことに気づけない。npm は engines が合わなくても、初めの設定では警告だけで入れるので、npm には任せない。古いときに編集を止める案は、Node.js のバージョンを直す編集もできなくなるので選ばない（DEC-rn4d と同じ）"
	depends_on:    ["SPEC-zdez", "SPEC-46rd", "SPEC-7dhv"]
}

nodes: "DEC-heab": {
	kind:          "Decision"
	title:         "verdict の値と、最後に出す要約の行を出力の約束に入れる"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。いまの実装も verdict に violation を入れ、最後に規則の数と違反の件数の行を出すが、REQ にもテストにもなかったので、verdict を大文字にする変更や件数を 1 増やす変更をどのテストも捕まえなかった（契約モデルの PoC）。verdict は値の閉じた一覧なので定義する REQ に並べる。所要時間は環境で変わるので約束に入れない。"
	depends_on: ["SPEC-fk92"]
}

nodes: "DEC-g2zn": {
	kind:          "Decision"
	title:         "仕様の語を、レビューの区分・実装待ち・モジュールなどに言い換える"
	status:        "agreed"
	reversibility: "easy"
	why:           "意味を保つ書き換えで、振る舞いは変えない。Issue と PR のタイトルを直すうちに、仕様の語が伝わりにくいことがわかった。「経路」はグラフの経路と、「保留」は判断の先送りと紛らわしい。「区画」「持ち主」「契約の差分」は、名前から何を指すか読み取れない。そこで、レビューの区分、実装待ち、モジュール、要求とテストの差分に言い換え、「持ち主」は「1 か所に書く」という決まりの形に書き直す。英語の識別子（route、pending、contract）は変えない。"
	depends_on: ["GOAL-1vh3", "GOAL-9bj3", "GOAL-m483", "GROUP-qv2f", "SPEC-2cmn", "REQ-47v0", "REQ-5y0y", "REQ-629a", "REQ-7ydd", "REQ-8nye", "REQ-abcq", "REQ-bnem", "REQ-fad6", "REQ-p048", "SPEC-pjre"]
}

nodes: "DEC-r8vk": {
	kind:          "Decision"
	title:         "impact のたどり方と GOAL-hnsk の入口の条件を定義ファイルに書く"
	status:        "agreed"
	reversibility: "easy"
	why:           "意味を保つ書き換えで、振る舞いは変えない。SPEC-e3mf は impact のたどり方を、GOAL-hnsk は入口の条件を docs/spec/ の表に任せていた。正本は定義ファイルなのに中身が文書にしかなく、文書を直すと仕様が変わる形だった。表の中身をそのまま REQ と GOAL に移し、文書の表は消せるようにする。起点の種類は閉じた一覧なので、ledger/AGENTS.md に沿って SPEC-e3mf が全部並べる。"
	depends_on: ["SPEC-e3mf", "GOAL-hnsk"]
}


nodes: "DEC-j6p8": {
	kind:          "Decision"
	title:         "コマンドの指定を誤ったときと定義ファイルの置き場がないときは評価できないとする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。知らないサブコマンドや不正な引数を渡したとき、または ledger/ がないときは、定義ファイルの違反を見つけたわけではない。現行の実装が返す「評価できない」を SPEC-zdez に書き、違反と取り違えないことを受け入れテストで確かめる。実装は変えない。"
	depends_on:    ["SPEC-zdez"]
}

nodes: "DEC-c5p5": {
	kind:          "Decision"
	title:         "Task をやめ、実装待ちの印だけを REQ ごとのファイルで残す"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の変更。Task の spec は REQ の goal と、issue は GitHub の Issue と重なり、作業の単位は Issue が受け持っている。Task にしかない役目は先に入れた検査を実装待ちにする pending だけだった。そこで Task と、Goal に届かない Task を止める規則（REQ-2q76）をやめ、実装待ちの印を REQ ごとに ledger/pending/ に 1 ファイル置く。1 件 1 ファイルなのは、印の追加と解除で PR どうしが同じファイルを取り合わないため。REQ-qyk0 の作業の単位は Issue に読み替える。"
	depends_on:    ["REQ-8nye", "SPEC-e3mf", "REQ-qyk0"]
	supersedes:    ["DEC-d2a0"]
}

nodes: "DEC-m3kv": {
	kind:          "Decision"
	title:         "着手できる Issue の読み出し先を特定のサービスに固定しない"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の変更。REQ-qyk0 は残す。ただし Issue と依存を GitHub の API から直接読む形にすると、whyline が GitHub に縛られる。読み出し先は差し替えられる形にし、GitHub はその 1 つとする。受け入れテストは GitHub を呼ばず、仮の読み出し先で確かめる。どう差し替えるかは GOAL-hnsk を始めるときに決める。"
	depends_on:    ["REQ-qyk0", "DEC-c5p5"]
}

nodes: "DEC-r8t3": {
	kind:          "Decision"
	title:         "決定の置き換えを依存と分けて記録する"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。置き換えた決定は新しい決定を採用する前提ではないので、depends_on と分けて supersedes で指す。SPEC-zs6k は depends_on だけを辿り、置き換え済みの決定への依存が残っていれば違反とする。"
	depends_on:    ["SPEC-zs6k"]
}

nodes: "DEC-dxrg": {
	kind:          "Decision"
	title:         "決定の置き換えが片方にしか書かれていなければ違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。片方を書き忘れると、やめた決定が有効に見えるか、何に置き換わったか分からなくなる。supersedes から status を計算して 1 か所に書く案は、古い決定だけを読んだ人やエージェントが、やめた決定だと気づけないので選ばない。代わりのない決定をやめるときも決定を書かせるのは、やめた理由を残すため。"
	depends_on:    ["SPEC-ed56"]
}

nodes: "DEC-t8rw": {
	kind:          "Decision"
	title:         "仮の決定には、見直す条件を必ず書く。なければ違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仮の決定は、見直す条件がないと whyline query roadmap の見直しの候補に出ず、仮のまま忘れられる。実際に 14 件のうち 10 件に条件がなく、どこにも出ていなかった。全部を合意させる案は、まだ試していないことまで決めさせるので選ばない。定義ファイルの形で必須にする案は、「合意したなら status を変える」という直し方を違反に書けないので、ルールにする"
	depends_on:    ["SPEC-n3kx"]
}

nodes: "DEC-x7j4": {
	kind:          "Decision"
	title:         "置き換え済みの決定を見送りとして数えない"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の変更。置き換え済みの決定による見送りは撤回済みなので、SPEC-d6aq では見送りの記録として数えない。仮の見送りは有効な記録として扱う。旧い見送りだけが残っている場合に、着手できる GOAL の放置を見逃さないため。"
	depends_on:    ["SPEC-d6aq"]
}

nodes: "DEC-t4v8": {
	kind:          "Decision"
	title:         "規則の出力が欠けたり検査がシグナルで止まったりしたときは評価できないとする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。既存の検査では、規則の結果の項目が欠けた場合と、検査の処理がシグナルで止まった場合を確かめていなかった。規則の結果に必要な項目が欠けている場合や、検査の処理が終了コードを返さずに止まった場合は、定義ファイルに違反があるか判断できない。そのため、どちらも評価できない条件として明記し、違反と取り違えないことを確かめる。"
	depends_on:    ["SPEC-zdez"]
}

nodes: "DEC-4r7m": {
	kind:          "Decision"
	title:         "検査の伸び方を測り、同じコミットの出力を完全一致で比べる"
	status:        "agreed"
	reversibility: "easy"
	why:           "別のプロジェクトの件数はまだ分からないので、固定件数の速さではなく、件数を倍にしたときの伸び方を守る。check は作業ツリーを書き換えず、同じ入力から同じ結果を返す。実行時間と Node の権限警告に含まれるプロセス ID が実行ごとに変わっていたため、計測値とその警告だけを出力から外し、加工しない標準出力・標準エラー・終了コードを比べる"
	depends_on:    ["SPEC-3xr7", "REQ-w6k2", "SPEC-fk92"]
}

nodes: "DEC-a8h4": {
	kind:          "Decision"
	title:         "PR の Artifacts の照合とはみ出しの検査は、手元のタスクとレビューで行い、CI では行わない"
	status:        "agreed"
	reversibility: "easy"
	why:           "Artifacts は判断を助けるもので、見逃しても致命的な欠陥にならず、CI の金額と時間に見合わない"
	revisit_if:    "Artifacts のない PR や、はみ出しの残った説明資料が、レビューで続けて見つかったとき"
}

nodes: "DEC-we5e": {
	kind:          "Decision"
	title:         "レビューの観点は文章をスキルのファイルに置き、ファイル名の ID でグラフに加える"
	status:        "agreed"
	reversibility: "easy"
	why:           "観点はほかのプロジェクトにも持ち出す共通の文章なので、定義ファイルには写さず、テストと規則と同じくファイル名の ID だけでグラフに加える（DEC-51z1）。矢印は定義ファイルの側から観点へ向け、観点の側からプロジェクト固有のものは指さない"
	depends_on:    ["SPEC-t6kc"]
}

nodes: "DEC-x4n6": {
	kind:          "Decision"
	title:         "機能の独立を設計上の決定ごとに調べ、計画と点検で同じ対応表を使う"
	status:        "agreed"
	reversibility: "easy"
	why:           "一つのファイルで別々の決定を扱うと、ファイル単位では実際にない輪が見える。機能の独立の観点に従い、要求への影響と実装の領域を二つの表に分ける。計画時は影響する REQ と決定を Issue に書く。マイルストーンの終わりに前回と比べ、散らばった決定と輪を作る決定だけを台帳に上げる。点検 Issue の Artifacts に根拠付きの辺の一覧（JSON）を正本として置き、そこから表示用の HTML を作る。後で別の Issue で、定義ファイルとコードから作るグラフへ移す。モジュール間の結合、依存の向き、テストが見逃した変異はそれぞれ GOAL-1vh3、#31、#100 で扱う"
	revisit_if:    "2 回の点検で採用された「直す Issue」が合計 0 件なら、点検の手順と観点のファイルを外す"
	depends_on:    ["VIEW-p4k7"]
}

nodes: "DEC-3tm3": {
	kind:          "Decision"
	title:         "SPEC-2cmn のうち、フックの設定から呼ばれるファイルを数える部分を REQ-2vgv に分ける"
	status:        "agreed"
	reversibility: "easy"
	why:           "意味を保つ分け方で、作るものの範囲は変えない。フックの設定は道具ごとに形が違い、どれを読むかがまだ決まっていない。実装待ちの印は REQ ごとに外すので、決まっている残りを先に実装済みにできるよう、決まっていない部分だけを別の REQ にする"
	depends_on:    ["SPEC-2cmn", "REQ-2vgv"]
}

nodes: "DEC-1pgg": {
	kind:          "Decision"
	title:         "impl に分類したファイルは、テストやタスクから使われても実装側に数える"
	status:        "agreed"
	reversibility: "easy"
	why:           "受け入れテストが src/a.ts を import すると src/a.ts が検査側になり、src/ だけを変えた実装の PR が違反になった。人が書いた分類を、たどって推測した分類より優先する。たどるのは、書き忘れた検査のファイルを拾うためで、impl と書いた所には要らない。src/ の中の検査の道具は、長い先頭で check と書けば表せる"
	depends_on:    ["SPEC-2cmn"]
}

nodes: "DEC-0g6f": {
	kind:          "Decision"
	title:         "GOAL が完了条件を満たしたかは、GOAL に足す完了条件の欄（通るべき REQ の一覧）で判定する"
	status:        "agreed"
	reversibility: "easy"
	why:           "実装待ちの印だけで判定すると、人が確かめる REQ（manual）を完了条件に入れられない。done_when に通るべき REQ を並べ、manual の REQ は人が確かめて confirmed に書いたものだけを通ったとする。期日は GOAL の due を使い、欄を増やさない"
	depends_on:    ["SPEC-gw3j"]
}

nodes: "DEC-5k3m": {
	kind:          "Decision"
	title:         "GOAL の完了条件の欄を done_when に、whyline query roadmap で完了候補を示す kind を done に改名する"
	status:        "superseded"
	reversibility: "easy"
	why:           "従来の欄名はシナリオで終了コードを表す項目と同じで、通るべき REQ の一覧だと分かりにくい。done_when なら、どの REQ が通れば GOAL の status を done にできるかが分かる。出力の kind も done にそろえ、完了条件の判定は変えない"
	depends_on:    ["SPEC-gw3j"]
}

nodes: "DEC-n3xt": {
	kind:          "Decision"
	title:         "whyline query roadmap の出力の欄名を next に、値を finish・start・revisit にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "kind は定義ファイルでノードの種類を表す欄と同じ名前で、値の done は GOAL の status の done と取り違える。出すのは次にすることなので、欄名も値もそう読める語にする（管理者が決めた）。欄名だけを変える案は、done の取り違えが残るので選ばない。GOAL の完了条件の欄を done_when とすることは DEC-5k3m から引き継ぐ"
	depends_on:    ["SPEC-gw3j"]
	supersedes:    ["DEC-5k3m"]
}

nodes: "DEC-r4w8": {
	kind:          "Decision"
	title:         "GOAL の status は完了条件から計算せず人が書き、done と完了条件の食い違いを検査で違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "完了条件を満たしても、続けるか閉じるかは管理者が決める。計算で done にすると、その判断の記録が残らない。人が書く status を残し、完了条件を満たさない done だけを違反にすれば、判断の余地を残したまま誤った done を止められる"
	depends_on:    ["SPEC-7hcx", "SPEC-gw3j"]
}

nodes: "DEC-4bm2": {
	kind:          "Decision"
	title:         "paths.cue の先頭は、最初のフォルダーがあるのに何にも当たらないときだけ違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "src/kernal/ のような書き間違いは、短い src/ に当たって軽い分類になり、誰も気づけない。当たらない先頭をすべて違反にすると、まだ src/ のない init 直後のリポジトリが落ちる。最初のフォルダーごと違う先頭（rulse/）は残る見逃しで、レビューの区分は「差分を読む」に倒れるが、検査側に数えられないので SPEC-2cmn は違反を出さない。これは分類のないファイルの側から見つける（SPEC-zvpj）"
	depends_on:    ["SPEC-8x8h", "SPEC-pjre", "REQ-mvyg"]
}

nodes: "DEC-km0x": {
	kind:          "Decision"
	title:         "impl の差分の上限は 400 行か 32,000 バイトとし、削除した行とバイトは 10 分の 1 で数える"
	status:        "superseded"
	reversibility: "easy"
	why:           "読まずにマージしてよい大きさの目安。行数だけだと長い 1 行に詰めた差分が軽くなるので、1 行 80 バイトとして 400 行分のバイト数でも測る。削除は読む量が少ないが、大量に消すと影響が広いので 0 にはしない。分類は基点と HEAD の両方の paths.cue で調べて重い方を採り、基点で分類のないパスは「全部読む」にする。HEAD だけで決めると、分類を書き換えたり足したりして軽くできる。行を実装と一緒に足せる場合は DEC-f007 に書く"
	revisit_if:    "whyline route を 2 週間使い、区分ごとの PR の数が分かったとき"
	depends_on:    ["SPEC-pjre"]
}

nodes: "DEC-wzvr": {
	kind:          "Decision"
	title:         "分類のないファイルを違反にし、最初のフォルダーの分類を先の PR で足してもらう"
	status:        "superseded"
	reversibility: "easy"
	why:           "分類のないファイルは SPEC-2cmn のどちらの側にも数えられず、書き間違いにも書き忘れにも気づけない（管理者が決めた）。最初のフォルダーに分類がなければ、その分類を先の PR で足す。分類のあるフォルダーの下だけを別の分類にするときは、フォルダーを先に入れ、次の PR で足す。逆の順では SPEC-8x8h の違反になる。綴りの近い語を探す案は、似ていない間違いを見逃すので採らない"
	depends_on:    ["SPEC-zvpj", "SPEC-8x8h", "SPEC-2cmn"]
}

nodes: "DEC-f007": {
	kind:          "Decision"
	title:         "新しい場所の分類の行と、なくなった場所の行の削除は、実装と同じ差分に入れてよい"
	status:        "agreed"
	reversibility: "easy"
	why:           "行を必ず先に分けると、README.md を足すだけで 2 回、src/ の移動は 3 回になった。新しい場所の行は、前からある検査を軽くできない（管理者が決めた）。分類の嘘は whyline route が「差分を読む」にして人が見る。足す行だけを許す案は移動が 2 回のまま残り、案内だけを直す案は README.md でも分けるので選ばない。分類のないファイルを違反にすることは DEC-wzvr から引き継ぐ"
	revisit_if:    "足した行の分類の間違いが、main に入ってから見つかったとき"
	depends_on:    ["SPEC-y9eb", "REQ-695g", "SPEC-zvpj", "SPEC-8x8h", "SPEC-2cmn"]
	supersedes:    ["DEC-wzvr"]
}

nodes: "DEC-7rgt": {
	kind:          "Decision"
	title:         "whyline guard は paths.cue の編集を止めず、足した分類は whyline route が最初に見せる"
	status:        "agreed"
	reversibility: "easy"
	why:           "whyline guard が paths.cue を検査側に数えると、行と実装を 1 回にまとめる前にエージェントが止まる。行の中身を編集の前に読み取るのは難しいので、whyline check に任せる。止めない代わりに、足した分類が大きな差分に埋もれないよう、whyline route の理由の最初に出す"
	depends_on:    ["SPEC-y9eb", "SPEC-avk3", "SPEC-6edn"]
}

nodes: "DEC-v61g": {
	kind:          "Decision"
	title:         "ファイル名そのものを free と書いた行は、使われ方から推測した検査側より優先する"
	status:        "agreed"
	reversibility: "easy"
	why:           "受け入れテストが一時フォルダーに作る README.md を、リポジトリの README.md と取り違え、README とスキルを一緒に変えた差分が違反になった。DEC-1pgg の impl と同じく、人が書いた分類を推測より優先する。フォルダーの free まで優先すると、docs/ の下に置いた検査の入力を見逃すので、名前を書いたファイルだけにする"
	depends_on:    ["SPEC-c8zs", "SPEC-2cmn"]
}

nodes: "DEC-t3kc": {
	kind:          "Decision"
	title:         "編集を判定できないときも、コマンドと同じく、理由をエージェントに知らせる"
	status:        "agreed"
	reversibility: "easy"
	why:           "終了コード 1 と標準エラーはエージェントに届かない。フックに渡る欄の名前が変わると、編集の守りが働かないまま作業が進み、CI で落ちるまで気づけなかった。止めない方針（DEC-rn4d）は変えない。止めると、壊れた paths.cue を直す編集もできない。PreToolUse と分からない入力にこの形で答えると、別のフックの出力として読まれるおそれがあるので、標準エラーのままにする"
	depends_on:    ["SPEC-7dhv"]
}

nodes: "DEC-9wq4": {
	kind:          "Decision"
	title:         "whyline 自身の開発でも検査側と実装側を分け、開発用の道具の dev/ は検査側に数える"
	status:        "agreed"
	reversibility: "easy"
	why:           "キットのテスト 4 本は、キットと同じ PR で直せるよう dev/kit-tests/ に分けて実装側にする。dev/ をどちらでもないとすると、dev/ だけの PR の一部が、誰も読まずにマージされる。実装側にすると、道具を足すたびに変える mise.toml と混ざる。マージ済みの 49 本に当てると、分け直しは検査側で 5 本、実装側で 20 本だった。違反かどうかを決める src/kernel/ も実装側に数える。どう読むかは側とは別に決める（DEC-k3wr、DEC-t8vn）"
	depends_on:    ["SPEC-2cmn", "SPEC-zvpj", "SPEC-pjre"]
}

nodes: "DEC-rn4d": {
	kind:          "Decision"
	title:         "whyline guard は触った側と逆の側の編集だけを止め、判定できないときは止めない"
	status:        "agreed"
	reversibility: "easy"
	why:           "判定できないときに SPEC-zdez の 2 を返すと、どちらのフックも編集を止めるので、壊れた paths.cue を直す編集までできなくなる。両方の側に触ったブランチを止めると、元に戻す編集もできない。どちらも whyline check が CI で止める。テストやタスクから参照されるファイルまではたどらず、分類だけを見る。編集のたびに待つ時間を短くするため。時間の上限は DEC-n9wd に書く。止めないときに許可を返すと、利用者への確認まで飛ばしてしまう。破壊的なコマンドは止め方が別の話なので SPEC-hq6t に分けた"
	revisit_if:    "guard が止めなかった編集で whyline check が落ちた例が 3 件たまったとき"
	depends_on:    ["SPEC-avk3", "SPEC-hq6t", "SPEC-2cmn", "REQ-8nye", "SPEC-zdez"]
}

nodes: "DEC-qyj1": {
	kind:          "Decision"
	title:         "変更の種類（製品・仕様・開発）を paths.cue の欄から決め、whyline route が返す"
	status:        "agreed"
	reversibility: "easy"
	why:           "本機能と開発者体験の 2 本の流れを PR ごとに見分けるため、開発者体験で要った仕組みを本機能に取り込む（管理者が決めた）。パスの分け方を仮のファイルと paths.cue の 2 か所に持つと食い違うので paths.cue に置く。レビューの区分は whyline 自身の rules/ のように検査側でも製品になるパスがあり、区分からは種類が決まらないので別の欄にする。2 種類以上に当たれば全部返し、混ざっていることを見えるようにする"
	depends_on:    ["SPEC-3aqd"]
}

nodes: "DEC-dm5c": {
	kind:          "Decision"
	title:         "最後まで動いた印がない受け入れテストのファイルを、合格ではなく違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "Node.js は、ファイルが途中で終わっても終了コードが 0 なら合格と報告する。実装が process.exit(0) を呼ぶだけで受け入れテストが通り、whyline route は小さい差分を自動マージの候補にしていた。自動でマージを始める前にふさぐ（管理者が決めた）。失敗の報告がないことを合格とみなすのが原因なので、合格の側に証拠を求める。process.exit を呼ぶ書き方を探す案は、書き方を変えると抜けるので採らない。テスト中だけ正しく動く実装は、この印では見分けられない"
	depends_on:    ["REQ-29tc", "REQ-8nye", "REQ-kkd8"]
}

nodes: "DEC-ja5k": {
	kind:          "Decision"
	title:         "アーキテクチャ特性は性能効率性、相互作用能力、保守性を優先し、柔軟性は諦める"
	status:        "agreed"
	reversibility: "costly"
	why:           "whyline は、push 前の検査の速さ、エージェントが出力だけで直せること、検査のスクリプトを小さく保つことを作りで優先する。管理者が単純さと実行時間を重視しており、この 3 つは後から作りを変えないと取り戻せないため。ほかの特性は REQ とテストで守る。柔軟性は優先せず、既存のコードへの導入が当面やりにくいことを受け入れる。"
	revisit_if:    "GOAL-wcvg を始めるとき。push 前の検査を、短くする作業をしても 60 秒以内に戻せないとき"
	depends_on:    ["CHAR-98yf", "CHAR-anf3", "CHAR-2dda", "CHAR-8a53", "CHAR-k56m", "CHAR-5khr", "CHAR-35mc", "CHAR-a227", "CHAR-1kpy", "GOAL-9bj3", "GOAL-wcvg"]
}

nodes: "DEC-1hpg": {
	kind:          "Decision"
	title:         "アーキテクチャ特性を定義ファイルの種類にし、順位の重なりと見直す条件のない諦めを違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "選んだ結果を Decision の文章だけに書くと、上位の特性を何で守らせるかを検査で追えない。順位が重なると、特性がぶつかったときにどちらを取るか決まらない。諦めた特性に見直す条件がないと、諦めたまま忘れられる。top に rank と checked_by が要ることは定義ファイルの形で守り、規則にしない"
	depends_on:    ["SPEC-eqx7", "SPEC-v8wg", "REQ-gcs4"]
}

nodes: "DEC-nfwf": {
	kind:          "Decision"
	title:         "守ると決めた特性（guarded）にも、守らせるものを必須にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。いまは top だけに checked_by を求めるので、guarded と書けば、何でも守っていない特性が守られているように見える。given_up は守らないと決めた特性なので求めない。シナリオに測り方があるかは、自由な文から機械では決められないので検査にしない。見直しの期限も、日付で結果が変わり REQ-w6k2 に反するので検査にしない"
	depends_on:    ["SPEC-bst4", "REQ-gcs4", "REQ-w6k2"]
}

nodes: "DEC-v8cr": {
	kind:          "Decision"
	title:         "whyline init の雛形の check で受け入れテストも走らせ、TypeScript は雛形にもキットの依存にも入れない"
	status:        "agreed"
	reversibility: "easy"
	why:           "雛形の check が whyline check だけを呼ぶと、受け入れテストが失敗しても、実装待ちの印を消し忘れても終了コード 0 で通る。REQ-8nye の「CI とローカルは同じ検査を呼ぶ」が、導入先では守られない。TypeScript は実装待ちのテストがあるときだけ要るので、すべての導入先には入れず、足りないときに入れるコマンドを出す"
	revisit_if:    "TypeScript を使わない導入先で受け入れテストを書くとき"
	depends_on:    ["REQ-csb2", "REQ-8nye"]
}

nodes: "DEC-c5hj": {
	kind:          "Decision"
	title:         "飛ばした受け入れテストは、理由や環境によらず違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "飛ばしたテストは何も確かめないのに、要件は確かめ済みとして数えられる。失敗するテストに skip を付けるだけで、違反 0 件になった。まだ作っていないものには、実装待ちの印がある。理由つきの skip を許すと、理由が本当かを機械で見分けられない"
	revisit_if:    "決まった OS でしか動かない要件を持つ導入先が出たとき"
	depends_on:    ["REQ-8nye", "SPEC-v6tn"]
}

nodes: "DEC-x4mt": {
	kind:          "Decision"
	title:         "lint に Oxlint を使い、検査を止めるコメントは lint とは別の検査で見つける"
	status:        "agreed"
	reversibility: "easy"
	why:           "速さと自作の規則の書きやすさで選んだ（管理者が決めた）。型を使う規則も含めた 88 ファイルの実測は、Oxlint 0.49 秒、Rslint 0.50 秒、ESLint 4.1 秒。Biome は ESLint の形の規則を読めない。ESLint の形の規則 1 つは前の 3 つで同じく動いたので、後で替えられる。自作の規則の仕組みは試験段階なので、版を固定し、違反の見本を毎回流す。Oxlint は自分を止めるコメントを設定で無効にできないので、別の検査で探す"
	revisit_if:    "Oxlint の自作の規則の仕組みが変わり、規則が続けて壊れたとき。型を使う自作の規則が 3 つを超えたとき（Oxlint は自作の規則に型の情報を渡さず、Rslint は渡す）"
	depends_on:    ["REQ-47v0", "REQ-43k0"]
}

nodes: "DEC-w4rn": {
	kind:          "Decision"
	title:         "依存の向きなど構造の決まりは全員への要求にせず、製品の REQ と受け入れテストで守る。3 層は選べる見本にする"
	status:        "agreed"
	reversibility: "costly"
	why:           "特定の構造を全員に求める根拠がない。守りたい性質は製品ごとに違い、道具を呼ぶ受け入れテストで守れることを実測した（管理者が決めた）。verify に種類を足す案は、終了コードの意味が道具ごとに違い、読み取りを whyline が抱えるので選ばない。残る穴：先の PR で設定の対象を狭めると、見本の違反は落ちたまま、外れた所の違反は通る。しきい値の緩和は後の REQ-5vw6 が止めるが、対象の範囲は含まない。設定だけの PR も「差分を読む」にして人が見る"
	revisit_if:    "道具を呼ぶ受け入れテストで、同じ不便が 3 件繰り返されたとき"
	depends_on:    ["REQ-w9qt", "SPEC-2cmn", "SPEC-pjre", "REQ-3k90", "REQ-26ed", "REQ-abcq", "REQ-5vw6", "GOAL-9bj3", "GOAL-m483", "GOAL-wcvg"]
	supersedes:    ["DEC-t7ys", "DEC-3cs0"]
}

nodes: "DEC-h2vq": {
	kind:          "Decision"
	title:         "要件は最後のマイルストーンまで先に書き、細かい仕様と設計はそのマイルストーンを始めるときに決める。マイルストーンは作る順番だけを決める"
	status:        "agreed"
	reversibility: "easy"
	why:           "DEC-t7ys のうち、DEC-w4rn が変えない部分を、要件に限って引き継ぐ。要件をマイルストーンごとに書き足すと、後のマイルストーンで作り直しになりやすい。細かい仕様と設計まで先に書くと、作る前に古くなるので、そのマイルストーンを始めるときに決める。3 層の骨格を最初のマイルストーンに含めることもやめる"
	revisit_if:    "マイルストーンを始めるときの読み直しで、その要件の半分以上を書き直したとき"
	supersedes:    ["DEC-t7ys"]
}

nodes: "DEC-p6zk": {
	kind:          "Decision"
	title:         "キットが配る設定は npm パッケージに置き、製品にはコピーせず読み込ませる"
	status:        "superseded"
	reversibility: "costly"
	why:           "DEC-3cs0 のうち、DEC-w4rn が変えない部分を引き継ぐ。コピーすると製品ごとに規則が古びる。戻すと製品側の全ファイルに手が入る。lint・依存・型の設定は、雛形には入れず、使う製品だけが読み込む"
	revisit_if:    "whyline の CLI を mise で入れる形に切り替えるとき"
	depends_on:    ["REQ-w9qt"]
	supersedes:    ["DEC-3cs0"]
}

nodes: "DEC-7qhm": {
	kind:          "Decision"
	title:         "3 層の見本に指定したフォルダーがないときは、対象なしで通さず、検査を失敗させる"
	status:        "agreed"
	reversibility: "easy"
	why:           "フォルダーの名前を変えたり書き間違えたりすると、検査の対象が 0 件になり、違反があっても通る。製品はそれに気づけない。警告だけ出して通す案は、終了コードしか見ない CI で見落とすので選ばない"
	depends_on:    ["SPEC-5wnr"]
}

nodes: "DEC-eh3s": {
	kind:          "Decision"
	title:         "止まったときと失敗したときは、起きたことと次にすることを書く。標準出力は JSON だけにそろえる"
	status:        "agreed"
	reversibility: "easy"
	why:           "空のリポジトリから立ち上げた 4 つのエージェントは、init が何も出さないので、4 つとも、何ができたかを別のコマンドで調べた。最初のコミットの前の check は、英語の内部の名前だけで止まった（#446）。うまくいったときや違反が出たときにも、次にすることを標準エラーに文で出す案は、標準エラーを捨てると手順も消え、2 つを混ぜて受け取る道具では JSON を読めなくなるので採らない"
	revisit_if:    "人が出力を直接読む場面で、JSON では読みにくくて困った例が出たとき"
	depends_on:    ["REQ-6v0f", "SPEC-7y50", "SPEC-fxz3", "SPEC-3qxr", "SPEC-fg0f", "SPEC-h6pv", "SPEC-32hr", "SPEC-sp31"]
}

nodes: "DEC-j6wt": {
	kind:          "Decision"
	title:         "実装待ちの件数を最後の 1 行に入れ、違反の行をそのすぐ前にまとめる"
	status:        "agreed"
	reversibility: "easy"
	why:           "実装待ちのテストがあっても、whyline test の最後の 1 行は違反 0 件としか言わず、残っていることに気づけない。違反と実装待ちの行は番号の順に混ざり、実際の CI のログでは、違反 1 件が実装待ち 9 件の間に埋もれていた（#446）。最後の 1 行を変えずに、件数を標準エラーに文で出す案は、標準エラーを捨てると件数も消えるので採らない"
	depends_on:    ["SPEC-fk92", "SPEC-rjm1", "SPEC-k9q0"]
}

nodes: "DEC-f5xm": {
	kind:          "Decision"
	title:         "同じ理由で失敗した実装待ちは、ファイルごとに 1 行にまとめる"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。アプリがまだない段階では、どのテストも同じ理由で落ち、49 行が並んだ。1 行の長さを切るだけでは 49 行のまま残る。違反をまとめないのは、直すテストを 1 件ずつ示すため。ファイルをまたいでまとめないのは、どの要件の話か分からなくなるため"
	revisit_if:    "まとめた行のせいで、別の原因の失敗を見落としたとき"
	depends_on:    ["SPEC-j6pf", "SPEC-k9q0", "SPEC-rjm1"]
}

nodes: "DEC-54cd": {
	kind:          "Decision"
	title:         "whyline check は、変更の検査がどのコミットの範囲を見たかを毎回出す"
	status:        "agreed"
	reversibility: "easy"
	why:           "コミットの前に走らせると、変更を見ていないのに違反 0 と出て、通ったと読まれる。未コミットの変更も調べる案は、同じコミットで CI と結果が分かれる。変更があるときだけ知らせる案も出力が変わり、REQ-w6k2 に反する。評価できないとして止める案は、作業の途中で使えない。定義ファイルとテストは作業ツリーから読むので、見ていないと言うのは変更の検査だけにする"
	revisit_if:    "毎回出しても、コミットの前の結果を合格と読む例が続いたとき"
	depends_on:    ["SPEC-3a8s"]
}

nodes: "DEC-g4rp": {
	kind:          "Decision"
	title:         "REQ を束ねる見出しの種類を SPEC から GROUP に変え、15 件の番号を付け直す"
	status:        "agreed"
	reversibility: "costly"
	why:           "SPEC は「この場面ではどうなるか」を書く仕様に使う（管理者が決めた）。見出しの SPEC を残すと、同じ接頭辞が 2 つの種類を指す。ID は変えない決まりの例外は、この 1 回と DEC-w3nd だけにする。4 文字の部分は残すので、前の番号からたどれる。前の番号は使い回さない。見出しをなくす案は、REQ をひとまとまりで読む手がかりと、見出しを起点にした影響の一覧がなくなるので採らない"
	depends_on:    ["REQ-gcs4", "SPEC-e3mf"]
}

nodes: "DEC-n5tq": {
	kind:          "Decision"
	title:         "仕様を独立した種類 SPEC にし、どの要件のためのものかを番号でつなぐ"
	status:        "agreed"
	reversibility: "costly"
	why:           "要件の文だけでは合否が決まらない場面を、受け入れテストの前に書いて残すため（管理者が決めた）。要件の中の欄に入れる案は、いくつもの要件が頼る仕様と、仕様どうしのつながりを引けない。仕様として書かれていた 27 件は、はじめは種類だけを変え、番号は DEC-w3nd で変えた。頼る先は文の番号から作るので、二重に書かなくてよい"
	revisit_if:    "仕様を先に書いた 3 件で、実装やレビューの途中の決め忘れが減らなかったとき"
	depends_on:    ["REQ-s4mk", "REQ-gcs4", "REQ-f8py"]
}

nodes: "DEC-c7qe": {
	kind:          "Decision"
	title:         "検査全体の時間では落とさず、週次の点検で報告して短くする"
	status:        "agreed"
	reversibility: "easy"
	why:           "検査全体の時間は、同じコードでも機械で変わる。短くした写しで 4 コアは 51 秒、2 コアは 105 秒だった。60 秒で落とすとコードが正しくても落ちるので、落とすのは行数のように、どの機械でも同じ結果になる上限だけにする（管理者が決めた）。300 秒に上げて落とす案は、遅くなっても長く気づかないので採らない。急に遅くなる作りは、件数を倍にしたときの伸び方で止める"
	depends_on:    ["SPEC-tbfe", "SPEC-3xr7", "CHAR-98yf"]
}

nodes: "DEC-k9qm": {
	kind:          "Decision"
	title:         "適応度関数は測るテストの中に書き、週次の点検では時間だけを残す"
	status:        "agreed"
	reversibility: "easy"
	why:           "守りたい性質、測り方、合否の基準を組み合わせた検査を適応度関数と呼ぶ。測定条件、限度を超えたときの対応、測るのをやめる条件も同じテストで読めるようにする。行数や件数は Git の履歴から数え直せる。適応度関数を定義ファイルの新しい種類にする案は、合否を知るのに定義とテストの両方を読む必要があり、配布する定義の形式を戻しにくい。main に取り込むたびに測定値を残す案は、書き込み権限と記録用のブランチが増え、機械の差で誤った警告が出やすい（#403）"
	revisit_if:    "GOAL-1vh3 を始めるときに配布するかを見直す。週次の点検で遅くなったと分かり、疑わしい変更の前後を同じ機械で測っても原因の PR を絞れないことが 2 回あれば記録の頻度を見直す"
	depends_on:    ["SPEC-3xr7", "REQ-x7kd", "SPEC-tbfe", "DEC-c7qe"]
}

nodes: "DEC-ak7y": {
	kind:          "Decision"
	title:         "シェルのコマンドは whyline が読み解き、止めるかはプロジェクトが選んだ Rego の決まりで決める"
	status:        "agreed"
	reversibility: "costly"
	why:           "各エージェントの設定の文字の照合では、前置きや入れ子で抜けた。危ない 24 通りのうち、Codex の規則は 10、Claude Code の deny は 15、読み解いてから判定する方法は 24 を止めた。止めたいものは製品ごとに違うので、全員には当てずに選ばせる（管理者が決めた）。評価できないときは止めずに知らせる。止めると、OPA を入れるまで何も実行できず、直すこともできない。判定に基点を使うのは、手元で決まりを消しても止めるため"
	revisit_if:    "選んだ決まりが評価できないまま、止めるはずのコマンドが実行されたとき"
	depends_on:    ["SPEC-hq6t", "SPEC-k602", "SPEC-b8mt", "SPEC-p8th"]
}

nodes: "DEC-j4vx": {
	kind:          "Decision"
	title:         "whyline guard が読み解く書き方は、ふだん使われて、文字だけで決まるものに限る"
	status:        "agreed"
	reversibility: "easy"
	why:           "nohup や mise x のあとの git push --force を止められなかった。後ろの引数か文字列をそのままコマンドにし、値を取るオプションが決まっているものを足す。parallel と env -S は、文字列の組み立て方が独自なので足さない。find -exec は、消す場所が文字で分からない。変数を含む rm -rf を止めると、一時フォルダーを消す普通の操作も止まる。pushd と cd - は、それまでの移動の記録が要る。強制 push を最後に止めるのは GitHub の設定"
	revisit_if:    "足さなかった書き方で、止めるはずの操作が実際に通ったとき"
	depends_on:    ["SPEC-x3st", "SPEC-hq6t", "SPEC-k602"]
}

nodes: "DEC-w7pc": {
	kind:          "Decision"
	title:         "policy/ がないときの表示に、フォルダーの名前を入れる"
	status:        "agreed"
	reversibility: "easy"
	why:           "「コマンドの決まり：なし」という表示を、経緯を知らない 2 体の AI エージェントに見せると、どちらも何のことか分からなかった。どこに置くものかが分かれば、利用者は自分で調べられる。表示の文は SPEC-hq6t から分ける。同じ要件のほかの約束は満たしているので、一緒にすると、表示だけを実装待ちにできない"
	depends_on:    ["SPEC-c4wn", "SPEC-hq6t"]
}

nodes: "DEC-k4pd": {
	kind:          "Decision"
	title:         "製品が自分の rules/ に書いた規則も、whyline check が実行する"
	status:        "superseded"
	reversibility: "easy"
	why:           "いまは規則のファイルの名前だけを見て、要件を確かめ済みにしている。読めない規則でも、必ず違反を返す規則でも、違反 0 件で通った。製品では規則を使えないと決める案は、設計の約束と、規則をすすめる 3 つのスキルを変えることになる。規則は定義ファイルのつながりを読むだけで、書き込みも通信もしない。合格と違反の見本を製品の規則にも求めるかは、使われてから決める"
	depends_on:    ["REQ-f8py"]
}

nodes: "DEC-9jxj": {
	kind:          "Decision"
	title:         "ルールは whyline の標準ルールだけにし、利用者のリポジトリの rules/ は実行しない"
	status:        "agreed"
	reversibility: "easy"
	why:           "ルールで調べられるのは定義ファイルのつながりなどで、利用者のアプリの動きは調べられない。ルールでしか書けない場面も見つからなかった。利用者のルールを実行すると、グラフの項目名が利用者との約束になり、名前を変えたときに違反 0 件のまま働かなくなる。実行する案（DEC-k4pd）は残りの PR が 1 本少ないが、必要になれば、あとから足せる。定義ファイルへの独自の検査は、CUE の制約か受け入れテストで書ける"
	revisit_if:    "CUE の制約でも受け入れテストでも書けない検査を、利用者が実際に必要としたとき。または、アプリの状態がグラフに入ったとき（GOAL-m483）"
	depends_on:    ["SPEC-xwdv", "REQ-f8py"]
	supersedes:    ["DEC-k4pd"]
}

nodes: "DEC-7vqx": {
	kind:          "Decision"
	title:         "確認の方法は test と manual だけにし、標準ルールの要件も受け入れテストで確認する"
	status:        "agreed"
	reversibility: "easy"
	why:           "利用者のルールは使えないので（DEC-9jxj）、rule を選ぶのは whyline の 9 件だけになり、そのためだけに、ルールのファイルを確認済みの根拠に数える処理が残っていた。ルールのテストはルールだけを動かすので、whyline check がルールを呼ばなくなっても、9 件のうち 4 件は気づけなかった。受け入れテストなら、例を書き写さずに、利用者と同じコマンドで確認できる。fixtures/ のテストを数える案は計算時間が増えないが、whyline だけの特別扱いと、この見逃しが残るので選ばない"
	depends_on:    ["SPEC-xwdv", "REQ-f8py", "REQ-wfs3", "REQ-nwaz"]
}

nodes: "DEC-5f2c": {
	kind:          "Decision"
	title:         "設定を読み解けないときは、どの版のどのファイルかを git show に渡せる形で出す"
	status:        "agreed"
	reversibility: "easy"
	why:           "読む設定は 5 つあり、基点と HEAD の両方を読むので、候補は 10 通りになる。いまは構文の誤りだけが出て、どれを直すか分からない。基点の側が壊れていると、手元のファイルを見ても誤りが見つからない。「版:パス」なら、git show に渡して壊れた中身をそのまま見られる。何が悪いかの文は読み解く道具ごとに違うので、文は決めない"
	depends_on:    ["SPEC-8wxb"]
}

nodes: "DEC-h7mk": {
	kind:          "Decision"
	title:         "検査側に数えるフックは、Claude Code と Codex がリポジトリから読む 3 つの設定に書かれたものにする"
	status:        "agreed"
	reversibility: "easy"
	why:           "利用者のホームの設定や settings.local.json は PR の差分に出ない。git のフックは置き場が道具ごとに違い、多くは mise のタスクから数えられる。Codex は hooks.json と config.toml の両方を読むので、片方だけでは抜けられる。Claude Code の手引きは command と args を分ける形をすすめるので、args も読む。引数に渡しただけのファイルも数えるが、多く数えても PR を分ける手間で済む。数え漏らすと、検査を弱める変更が実装と同じ PR に入る"
	revisit_if:    "対応するエージェントが増えたとき、または、呼んでいないファイルが検査側に数えられて PR を分けることが 2 回起きたとき"
	depends_on:    ["REQ-2vgv", "SPEC-2cmn"]
}

nodes: "DEC-d0ce": {
	kind:          "Decision"
	title:         "コマンドの行き先が作業フォルダーの外かは、リンクをたどった実体の場所で決める"
	status:        "agreed"
	reversibility: "easy"
	why:           "パスの文字だけで見ると、中に置いたリンクを通して外のファイルを消すコマンドが通る。編集の判定はすでに実体で見ている。リンクを通る引数をすべて外とみなす案は、中どうしを結ぶリンクやリンク自身の削除まで止める。最後のリンクをたどらないのは、rm がリンクの先を消さないため"
	depends_on:    ["SPEC-2g45"]
}

nodes: "DEC-w2gx": {
	kind:          "Decision"
	title:         "影響の一覧と GOAL の完了条件は、要件につながる仕様までたどる"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様を別の種類に分けると、要件だけを見る一覧と完了条件から漏れるため。未決の仕様にはテストも実装待ちの印も求めないので、完了条件で見ないと、決めないまま GOAL を done にしても違反 0 件で通る（定義ファイルの写しで確かめた）。影響は、番号を書いた文からもたどる。書いた先が変われば、書いた側の文も見直しが要るため。いまある仕様 27 件のうち、つなぐ要件が分かる 10 件だけを先につなぐ。残りは文を変えるときにつなぐ"
	revisit_if:    "影響の一覧が長くなり、直す前に読まれなくなったとき"
	depends_on:    ["DEC-n5tq", "REQ-h2vc", "REQ-j9tf", "SPEC-4wd7", "SPEC-m8kt", "SPEC-r5ye"]
}

nodes: "DEC-a9pd": {
	kind:          "Decision"
	title:         "GOAL に、誰が何に困り何を得たいかを書く欄 need を足し、省けるようにする"
	status:        "agreed"
	reversibility: "easy"
	why:           "GOAL の題名は「〜できる」という機能の言い方で、要件の文にない場面をどちらに決めるかを、目的から選べなかったため。題名を書き直す案は、一覧で読む短い名前がなくなるので選ばない。必須にする案は、いま使っている定義ファイルが違反になり、立ち上げのときに形だけの文を書かせるので選ばない"
	revisit_if:    "need を読まずに仕様を決めたための手戻りが 2 回起きたとき"
	depends_on:    ["REQ-7rj7", "GOAL-9bj3"]
}

nodes: "DEC-b5hx": {
	kind:          "Decision"
	title:         "使われ方と次の方向は GOAL に書き、whyline query roadmap で作業の前に渡す"
	status:        "agreed"
	reversibility: "easy"
	why:           "方針と合わずに閉じた PR 6 本のうち 5 本（#463 など）は、管理者の考える使われ方が書かれておらず、1 本（#490）は、次の GOAL で変えにくくなる作り方だった。GOAL に書けば、要件から必ずたどれ、変えるときに承認を通る。need を長くする案は困りごとと前提が 1 文に混ざり、別の文書にする案は GOAL や決定と同じことを 2 か所に書き、AGENTS.md に書く案はどの要件に関わるかが分からないので選ばない。使う手順は書かない。書いても見つかる問題が増えなかった（#455）。次の方向は、同じ要件を満たす 2 つの作り方から選ぶときだけに使い、機能を足す理由にはしない"
	revisit_if:    "書き足したあとの 4 週間に、レビューで指摘した「頼まれていない追加」と「まだない要件のための作り込み」の件数が、前の 4 週間より増えたとき。次の方向を渡すのを止め、管理者に見せる"
	depends_on:    ["REQ-t5kd", "SPEC-m3vy", "SPEC-h7cn", "DEC-a9pd"]
}

nodes: "DEC-n8vq": {
	kind:          "Decision"
	title:         "要件の状態は whyline query requirements が出し、テストは動かさない"
	status:        "agreed"
	reversibility: "costly"
	why:           "仕様の追加。状態を出すコマンドがなく、アプリが定義ファイルを読んで数え方を書き直した。同じ数え方は whyline の公開ページにもあり、片方だけ変わると数が食い違う。done まで出すのは、仕様をたどる所がいちばん間違えやすいため。テストを動かす案は、問い合わせに時間がかかり、権限も要るので選ばない。合格したかは whyline test で分かる。roadmap に足す案は、作業の開始時に AI へ渡す量が増えるので選ばない"
	revisit_if:    "使う側が、done や state から別の数え方をもう一度書いたとき"
	depends_on:    ["REQ-w4nc", "SPEC-h9rd"]
}

nodes: "DEC-w7xe": {
	kind:          "Decision"
	title:         "目的の題名と状態と、先に終える目的は whyline query goals が出す"
	status:        "agreed"
	reversibility: "costly"
	why:           "仕様の追加。進みを目的ごとに並べるアプリが、題名と状態のためだけに定義ファイルを読んだ。目的を進める順に並べるには、先に終える目的も要る。requirements の行に足す案は、要件がまだない目的が出ず、定義ファイルを読む所が残るので選ばない。requirements に目的の行を混ぜる案は、全部の行を要件として数えるツールが数え間違えるので選ばない。項目は、使う場面のある 4 つだけにする。あとから足せるが、減らすと使う側が壊れるため"
	revisit_if:    "使う側が、この 4 つのほかの項目のために、定義ファイルをもう一度読んだとき"
	depends_on:    ["REQ-w4nc", "SPEC-g3wd", "DEC-n8vq"]
}

nodes: "DEC-g8qv": {
	kind:          "Decision"
	title:         "グループと決定は whyline query groups と whyline query decisions が出す"
	status:        "agreed"
	reversibility: "costly"
	why:           "仕様の追加。要件を見せるアプリが、グループの題名と中身、決定の理由のために定義ファイルを読んでいて、書き方が変わると動かなくなる。requirements の行に足す案は、同じ決定が何行にも出て、要件につながらない決定が出ないので選ばない。定義ファイルをそのまま出す案は、書き方の変更が使う側に届くので選ばない。項目は、画面で使うものだけにする。見直す条件や戻しやすさは、使う場面がないので出さない。あとから足せるが、減らすと使う側が壊れるため"
	revisit_if:    "使う側が、出していない項目のために、定義ファイルをもう一度読んだとき"
	depends_on:    ["REQ-w4nc", "SPEC-g7rp", "SPEC-d5cn", "DEC-w7xe"]
}

nodes: "DEC-gdf6": {
	kind:          "Decision"
	title:         "PR の検査は mise run ci にまとめ、CI の設定はサービスごとにそれを呼ぶだけにする。付けなければ GitHub 用を置く"
	status:        "agreed"
	reversibility: "easy"
	why:           "利用者が GitHub を使うとは限らないので、検査と区分の処理を特定のサービスに縛らない（DEC-m3kv と同じ考え）。mise.toml のタスクに置けば、どの CI でも手元でも同じに動き、受け入れテストも CI なしで確かめられる。サービスを足すときは、呼ぶだけの設定と、その仕様とテストを足す。拡張の仕組みは作らない。既定は、広く使われている GitHub にする。区分は変えた場所だけで決まり、落ちた変更も「ずれだけ見る」になりうるので、検査が通ったときだけ出す。共有ワークフローを呼ぶ形は、バージョンを 2 か所で上げるので選ばない"
	revisit_if:    "GitHub 以外のサービスの設定を配るとき、または、置いたファイルをキットの更新のたびに直すことになったとき"
	depends_on:    ["REQ-d5fk", "SPEC-c7ht", "SPEC-80xn", "SPEC-ppab", "SPEC-n6vc", "SPEC-92k8", "DEC-m3kv"]
}

nodes: "DEC-t3gy": {
	kind:          "Decision"
	title:         "積んだ PR の下のブランチは、Git のブランチごとの設定に書く"
	status:        "agreed"
	reversibility: "easy"
	why:           "仕様の追加。フックはいつも main と比べるので、検査の PR に積んだ実装の PR では、実装の編集が止まった。環境変数は、動いている AI のフックに途中から渡せないので選ばない。履歴から下のブランチを推測する案は、候補が複数あると黙って違う相手と比べるので選ばない。Git の設定なら、worktree でも同じに読め、ブランチを消すと消える。設定を書けば手元の守りは外せるが、GitHub の検査はこの設定を読まないので、マージの前に止まる"
	revisit_if:    "この設定で手元の守りを外した変更が、GitHub の検査も通ったとき"
	depends_on:    ["SPEC-b2ks", "SPEC-ppab"]
}

nodes: "DEC-r7wk": {
	kind:          "Decision"
	title:         "whyline の CLI は、GitHub Release に付けた配布ファイルを URL で指定して入れる。スキルとフックも同じタグで入れ、npm には公開しない"
	status:        "superseded"
	reversibility: "easy"
	why:           "配布元で作ったファイルのパスを指定すると、複製した先で npm ci が止まる。配布ファイルを利用者のリポジトリにコミットする案は、更新のたびに古いファイルが履歴に残り、利用者が whyline をビルドする手間もなくならないので選ばない。Git から直接入れる案は、利用者の手元でビルドが走るので選ばない。npm への公開は、公開用のアカウントと権限の管理が増えるので、今は選ばない。npm 12 は URL からの導入を初めの設定で断るので、利用者の .npmrc で許可する。CLI とスキルのタグをそろえると、利用者が選ぶバージョンは 1 つで済む"
	revisit_if:    "npm が URL からの導入を設定でも許可できなくしたとき、または GitHub から取得できない環境で使いたい利用者が出たとき"
	depends_on:    ["REQ-amv5"]
}

nodes: "DEC-v3ns": {
	kind:          "Decision"
	title:         "バージョンは SemVer に従う。1.0.0 までは、利用者が何かを直さないと更新できない変更でマイナーバージョンを、ほかの変更でパッチバージョンを上げる"
	status:        "agreed"
	reversibility: "costly"
	why:           "利用者が番号から知りたいのは、更新するだけで済むか。検査のツールでは、不具合の直しでも通っていたリポジトリが違反になるので、変更の種類でなく利用者の直しの有無で分ける。何を直しに数えるかは docs/versioning.md に書く。毎回マイナーバージョンを上げる案は、直しの要るリリースを番号で見分けられないので選ばない。違反が増えても不具合の直しならパッチバージョンだけを上げる案は、更新した人の CI が予告なく落ちるので選ばない"
	revisit_if:    "1.0.0 を出すとき、または利用者が番号だけで更新を決めて CI を落としたとき"
	depends_on:    ["REQ-amv5", "DEC-vey2"]
}

nodes: "DEC-h8tc": {
	kind:          "Decision"
	title:         "親 Issue が 1 つ終わるたびにリリースし、小さな直しだけなら 3 日を上限に待ち、使えない・見逃す・消すおそれのある不具合を直したときは待たずに出す"
	status:        "agreed"
	reversibility: "easy"
	why:           "親 Issue は、利用者ができるようになることを 1 文で言える変更にする。まとまりごとに出せば、説明文を 1 つの話で書ける。週に 1 回では、AI が作る速さに対して遅い。マイルストーンごとでは大きすぎ、マージのたびでは更新と承認が多すぎる。親 Issue がしばらく終わらない間も直しが届くように、上限の日数を置く。出す前に、前のバージョンから更新して、説明文に書いた直しだけで検査が通ることと、ほかの親 Issue の途中の変更が害にならないことを確認する"
	revisit_if:    "直しだけのリリースが 2 回続いたとき、または途中の変更のせいでリリースを 2 回待たせたとき"
	depends_on:    ["DEC-v3ns"]
}

nodes: "DEC-q5bw": {
	kind:          "Decision"
	title:         "直すのは最新のバージョンだけにし、公開したものに不具合があれば、消さずに印を付けて次のバージョンを出す"
	status:        "agreed"
	reversibility: "easy"
	why:           "管理者が 1 人なので、古いバージョンにも直しを入れると、検査と公開の手間が倍になる。公開した Release を消すと、そのバージョンを指定したリポジトリで whyline を入れられなくなる。使わないほうがよいことは、題名と説明文の先頭に書く。消すのは、秘密の値のように公開し続けられないものが入ったときだけにする"
	revisit_if:    "1.0.0 を出すとき、または最新に上げられない理由のある利用者が出たとき"
	depends_on:    ["DEC-vey2", "DEC-v3ns"]
}

nodes: "DEC-m2xg": {
	kind:          "Decision"
	title:         "1.0.0 は、マイルストーンの数ではなく、ほかのリポジトリで使えていて、書き方が落ち着いたことを見て出す"
	status:        "agreed"
	reversibility: "irreversible"
	why:           "1.0.0 は、守るものを簡単には変えないという約束なので、使われて形が落ち着いたかで決める。条件は 3 つ。whyline 以外の 1 つ以上のリポジトリで使い、2 回以上更新した。直近の 1 か月、利用者の直しが要る変更を出していない。守ると書いたものを受け入れテストで確認している。M1 を終えたときに出す案は、ほかのリポジトリで試す前なので早い。M6 まで待つ案は、残りがおもに機能の追加で、待つ理由にならない"
	revisit_if:    "条件を満たす前に、管理者のほかに続けて使う人が出たとき"
	depends_on:    ["DEC-v3ns"]
}

nodes: "DEC-3hkp": {
	kind:          "Decision"
	title:         "ツールに許す権限はカテゴリーごとに文で決め、書き間違いによる事故を防ぐために使う"
	status:        "agreed"
	reversibility: "easy"
	why:           "何を許すかが対応表のコードにしかなく、広げる変更をしても、食い違う文がないので気づけなかった。この権限は、ツールの書き間違いで利用者のファイルを書き換える事故を防ぐためのもの。悪意のあるコードは防げない。起動した子プロセスには効かず、Node.js 24 では通信も止まらない（#393 で実測）。glue を制限しないのは、利用者のテストが一時ファイルやネイティブアドオンを使うため。信頼できるリポジトリでだけ動かす"
	revisit_if:    "通信が要るツールを足すとき、または Node.js の権限で通信を止められるようになったとき"
	depends_on:    ["SPEC-q7vt", "REQ-ndrt"]
}

nodes: "DEC-n9wd": {
	kind:          "Decision"
	title:         "whyline guard の時間の上限は、最初の 1 回を 200 ms、2 回目からを 120 ms とし、超えてもテストは落とさない"
	status:        "agreed"
	reversibility: "easy"
	why:           "編集とコマンドのたびに待つ時間なので、上限を決めた（管理者が決めた、#263）。最初の 1 回は、Node.js がコードを変換する時間が加わるので分ける。フックの設定に書いたコマンドを 15 回動かし、中央値で比べる。mise がツールを探す時間も含める。機械によって変わるので、テストは落とさない。超えたら、上限を変えずに管理者に知らせる。どちらも 200 ms にする案は、2 回目からが 2 倍近く遅くなっても気づけないので選ばない"
	revisit_if:    "同じ環境で、上限を超える値が続いたとき"
	depends_on:    ["SPEC-avk3", "SPEC-hq6t"]
}

nodes: "DEC-msg9": {
	kind:          "Decision"
	title:         "レビューの区分を PR に出す要件を、コードを置くサービスの機能の名前で書かない"
	status:        "agreed"
	reversibility: "easy"
	why:           "意味を保つ書き換え。必須のステータスと PR のラベルは GitHub の機能なので、要件に書くと、ほかのサービスを使う利用者には満たせない（DEC-m3kv と同じ考え）。要件には、区分と理由が PR を見る人に分かることだけを残し、GitHub での出し方は仕様に分ける。サービスを足すときは、仕様とテストを足す。要件から外す案は、区分を PR に出す約束が利用者向けの要件から消えるので選ばない"
	depends_on:    ["REQ-w3ny", "SPEC-8vhv", "DEC-m3kv"]
}

nodes: "DEC-k3wr": {
	kind:          "Decision"
	title:         "PR の読み方は、差分の大きさではなく変えた場所で決め、paths.cue の reads に書く"
	status:        "agreed"
	reversibility: "easy"
	why:           "大きい差分ほど人は細かく読めず、実装だけの PR 48 本で見つかった動きの誤り 10 件は、どれも別の AI のレビューが見つけた。大きさは、PR を分ける合図と、壊して試す例を増やす合図に使う。前は読み方を paths.cue の分類、whyline route、自動マージの判定の 3 か所に書いていて、「読まずにマージ」と表示した PR が自動ではマージされなかった。書く所は reads だけにする。書き忘れが軽いほうに倒れないよう、reads にない場所は「差分を読む」にし、利用者のひな型もそこから始める。paths は担当を分けるためのもので、変わる理由が違うので兼ねさせない"
	revisit_if:    "大きさの上限があれば人が見つけられたはずの誤りが、マージのあとに 1 件見つかったとき"
	depends_on:    ["REQ-v6hr", "SPEC-pjre", "SPEC-r6pj", "DEC-f007"]
	supersedes:    ["DEC-km0x"]
}

nodes: "DEC-w3nd": {
	kind:          "Decision"
	title:         "REQ- の番号のまま残した仕様 27 件を、SPEC- の番号に付け替える"
	status:        "agreed"
	reversibility: "costly"
	why:           "番号の先頭だけで、要件か仕様かが分かるようにするため（管理者が決めた）。ID は変えない決まりの 2 回目の例外で、これで終わりにする。4 文字の部分は残すので、REQ- で書かれた前の Issue や PR からもたどれる。前の番号は使い回さない。種類だけを変えたままにする案は、番号を見ても区別がつかず、例外の一覧もスキーマに残るので採らない"
	depends_on: ["REQ-gcs4", "SPEC-t6kc", "SPEC-eqx7", "SPEC-v8wg", "SPEC-zs6k", "SPEC-zdez", "SPEC-fk92", "SPEC-e3mf", "SPEC-n2qg", "SPEC-3xr7", "SPEC-pjre", "SPEC-6edn", "SPEC-3aqd", "SPEC-8x8h", "SPEC-zvpj", "SPEC-2cmn", "SPEC-y9eb", "SPEC-c8zs", "SPEC-avk3", "SPEC-hq6t", "SPEC-k602", "SPEC-b8mt", "SPEC-p8th", "SPEC-tbfe", "SPEC-gw3j", "SPEC-d6aq", "SPEC-7hcx", "SPEC-8xgw"]
}

nodes: "DEC-9nqe": {
	kind: "Decision"
	title: "分類がなければ調べていない検査を知らせ、差分で分類をなくしたら違反にする"
	status: "agreed"
	reversibility: "easy"
	why: "分類（paths）がないと、検査側と実装側を同じ差分で変えても違反 0 と出て、調べて問題がなかったと読まれる。はじめからないときは、使わないと決めたのか、書いていないだけかを区別できないので、違反にせず知らせる。差分でなくなったときは、それまで止めていた変更が通るようになるので、違反にする。評価できないとして止める案は、分類を使わないリポジトリで whyline check を使えなくするので選ばない。SPEC-zvpj の、分類が空なら違反にしないことは変えない"
	depends_on: ["REQ-m6vq", "SPEC-9nqe", "SPEC-5tdj", "SPEC-zvpj", "SPEC-3a8s"]
}

nodes: "DEC-v0x4": {
	kind:          "Decision"
	title:         "ワークフローの run: 行から呼ばれるファイルは、それだけでは検査側に数えない"
	status:        "agreed"
	reversibility: "easy"
	why:           "数えるには、ワークフローを読み解く実装が要る。シェルの書き方には幅があり、読み違えると正しい PR を違反にする（管理者が決めた）。呼ばれるファイルは、paths.cue に検査側と書けば数えられ、分類がなければ SPEC-zvpj の違反になる。free のフォルダーに置いて run: 行からだけ呼ぶファイルは、残る見逃し"
	revisit_if:    "run: 行からだけ呼ばれるファイルを、製品の変更と一緒に緩めた PR が見つかったとき"
	depends_on:    ["SPEC-4vjv", "SPEC-2cmn"]
}

nodes: "DEC-2z62": {
	kind:          "Decision"
	title:         "状態名や種類名の直書きは lint の規則で見つけ、規則に渡す名前は抽出結果から組み立てる"
	status:        "agreed"
	reversibility: "easy"
	why:           "ソースを文字列として検索すると、代入、ログ、コメントに出る同じ語も拾い、比較と case の値だけに絞れない。名前の一覧を手で書くと、状態を足したときに直し忘れて見逃す。比べる相手の型や判別キーまで見るかは決めていない（SPEC-w3h1）"
	depends_on:    ["REQ-47v0", "SPEC-bg32", "SPEC-w3h1", "REQ-26ed", "SPEC-85te"]
}

nodes: "DEC-q9tx": {
	kind:          "Decision"
	title:         "M1（GOAL-9bj3）の次は GOAL-m483 を始める。その要件と仕様に受け入れテストがそろうまで、GOAL-ajzv と GOAL-hnsk も含めて計画中のままにする"
	status:        "superseded"
	reversibility: "easy"
	why:           "GOAL を始めると、その要件と仕様のすべてに受け入れテストが要る（REQ-f8py）。GOAL-m483 はまだ 14 件にテストがなく、細かい仕様はこれから決める（DEC-h2vq）。GOAL-ajzv と GOAL-hnsk は、始める条件に当たる出来事があっても、同時に進めると手が分かれるので GOAL-m483 のあとに回す。準備が済むまで M1 を進行中のままにすると、M1 の残りと次の準備を見分けられない"
	revisit_if:    "GOAL-m483 の要件と仕様に、受け入れテストがそろったとき"
}

nodes: "DEC-p6sd": {
	kind:          "Decision"
	title:         "性質を確認するテストを、レビューの区分の判定とコマンドの読み取りで先に始める"
	status:        "agreed"
	reversibility: "easy"
	why:           "実装だけの PR 48 本で見つかった動きの誤り 10 件のうち 6 件（#316、#337、#494）は、受け入れテストの例に書いていない組み合わせで起きた。「ファイルを足しても区分は軽くならない」のような性質を、機械の作った多数の入力で確認する。6 件を止められるというのは見立てなので、直す前のコードに同じテストを当てて、止まった数を記録する。要件ごとに検証の厚さを選ぶ仕組み（REQ-ne7m）は、GOAL-hnsk のまま動かさない。テストを足すだけなら、定義ファイルの形も利用者の使い方も変わらないため"
	revisit_if:    "直す前のコードで止まった誤りが、6 件のうち 3 件に届かなかったとき"
	depends_on:    ["SPEC-pjre", "SPEC-2cmn"]
}

nodes: "DEC-d5nj": {
	kind:          "Decision"
	title:         "M1（GOAL-9bj3）の次は GOAL-d61y を始め、GOAL-m483 はそのあとにする。GOAL-ajzv と GOAL-hnsk も、計画中のままにする"
	status:        "agreed"
	reversibility: "easy"
	why:           "GOAL-m483 の要件と仕様には、状態遷移でも例外でもないものが 12 件混ざり、いつ終わるかが分かりにくい。ほかのリポジトリで使い始めるのも GOAL-m483 の終わり近くになる。先に使えば、分かった問題を状態遷移の仕様を決める前に生かせる。1 週間で区切る案は、確かめ終わらなくても次へ進むので選ばない。既存のコードへの導入（GOAL-wcvg）を先にする案は、例外と定期的な見直しが先に要り、使い始めるまでが長いので選ばない。GOAL-ajzv と GOAL-hnsk は、同時に進めると手が分かれるので、あとに回す"
	revisit_if:    "使うアプリの開発をやめたとき。または、そこで困ったことの半分以上が、状態遷移の検査がないことによるとき"
	depends_on:    ["GOAL-9bj3", "GOAL-d61y", "GOAL-m483", "GOAL-wcvg"]
	supersedes:    ["DEC-q9tx"]
}

nodes: "DEC-1eds": {
	kind:          "Decision"
	title:         "ほかのリポジトリで試す量は、PR のマージ 10 件と whyline の更新 2 回にする"
	status:        "provisional"
	reversibility: "easy"
	why:           "更新の 2 回は 1.0.0 を出す条件（docs/versioning.md）に合わせた。マージの 10 件は GOAL-1vh3 を始める条件の 20 件の半分で、使った結果から決めた数ではない。日数では決めない。使わない日が続いても過ぎてしまい、確かめたことにならないため"
	revisit_if:    "マージが 5 件たまり、1 件ごとに困ったことがいくつ出るかが分かったとき"
	depends_on:    ["REQ-at3w"]
}

nodes: "DEC-4van": {
	kind:          "Decision"
	title:         "自動マージと、AI どうしのレビューが済んだかの判定は、GOAL-d61y を終えるまでほかのリポジトリに配らない。whyline 自身では使い続ける"
	status:        "agreed"
	reversibility: "easy"
	why:           "どちらも人が判断するのを助けるより、人が見ずに済む範囲を広げる仕組みになる。自動マージを配るには、導入先に書き込みの権限を求める。#640 で読み方を場所で決めるようにすると、導入先の PR は「差分を読む」から始まるので、軽く読んでよい場所を人が書くまで、自動マージの対象がない。AI どうしのレビューの判定は、whyline で使う AI の組み合わせに合わせて作ってあり、そのままでは使えない。先に、どこを見ればよいかが分かる仕組みを配る"
	revisit_if:    "GOAL-d61y の REQ がすべて合格したとき"
	depends_on:    ["GOAL-d61y", "REQ-kkd8"]
}

nodes: "DEC-vey2": {
	kind:          "Decision"
	title:         "whyline の CLI は、GitHub Release の配布ファイルを mise で入れ、GitHub の証明がないファイルは入れない。スキルとフックは同じタグを APM で入れ、npm には公開しない"
	status:        "agreed"
	reversibility: "easy"
	why:           "npm の URL で入れる形は、npm 12 で .npmrc の許可が要り、CLI の依存が利用者の package.json に混ざる。mise なら雛形がすでに使い、全 OS のハッシュを mise.lock に残せる。依存も入れた 1 つのファイルにし、入れるときに npm を使わない。証明は初めて入れるときに必ず確認し、2 回目からは mise.lock のハッシュで確認する。毎回証明を確認する案は、CI のたびに通信先が増えるので選ばない"
	revisit_if:    "mise が証明を必須にする設定をなくしたとき、または mise を使えない利用者が出たとき"
	depends_on:    ["REQ-amv5", "REQ-bet8"]
	supersedes:    ["DEC-r7wk"]
}

nodes: "DEC-x5ka": {
	kind:          "Decision"
	title:         "whyline のバージョンは mise.toml と apm.yml の 2 か所に書き、食い違いは whyline check で違反にする"
	status:        "agreed"
	reversibility: "easy"
	why:           "mise.toml から apm.yml を読んで 1 か所にする案は、apm.yml が読めないと mise のコマンドがすべて止まり、直すための APM も動かせない（実測）ので選ばない。2 つのファイルを書き換えるコマンドを足す案は、使うのが更新のときだけなので選ばない。APM が apm.lock.yaml に書くバージョンと比べれば、設定を足さずに気づける"
	revisit_if:    "APM が apm.lock.yaml にバージョンを書かなくなったとき、または更新でそろえ忘れる不便が 3 件出たとき"
	depends_on:    ["REQ-38cs", "DEC-vey2"]
}

nodes: "DEC-zv4r": {
	kind:          "Decision"
	title:         "AGENTS.md の約束が古いことは、whyline check が、CLI と一緒に配る約束の文と比べて見つける"
	status:        "agreed"
	reversibility: "easy"
	why:           "whyline のタグを上げたあとに apm compile を忘れると、AGENTS.md の約束が古いまま残り、apm audit --ci も通る（実測）。apm compile を別のフォルダーで動かして比べる案は、apm_modules がないと失敗し、配る CI は apm install を動かさないので選ばない。開始時のフックで知らせる案は、古いままマージできるので選ばない。CLI が持つ文と比べれば、手元でも CI でも同じ結果になる"
	revisit_if:    "APM が約束の文を書き換えて AGENTS.md に入れるようになったとき"
	depends_on:    ["REQ-j0fd", "DEC-x5ka"]
}

nodes: "DEC-3gmg": {
	kind:          "Decision"
	title:         "whyline が配る lint・依存・型の設定は APM のパッケージに入れ、利用者のリポジトリにはコピーせず apm_modules から読み込ませる"
	status:        "provisional"
	reversibility: "costly"
	why:           "コピーすると利用者ごとにルールが古びる。CLI を npm で入れなくなるので、npm パッケージからは読めない。設定だけの npm パッケージを残す案は、バージョンを書く所が 3 つになり、.npmrc も残るので選ばない。apm_modules はコミットしないので、設定を使うリポジトリでは、検査の前に apm install を動かす。戻すと利用者の設定ファイルに手が入る"
	revisit_if:    "APM が apm_modules の中の置き場所を変えたとき"
	depends_on:    ["REQ-w9qt"]
	supersedes:    ["DEC-p6zk"]
}

nodes: "DEC-pxt7": {
	kind:          "Decision"
	title:         "すべての要件と仕様に、足す理由の決定を求める。リポジトリごとの設定も、前からあるものの例外も作らない"
	status:        "agreed"
	reversibility: "easy"
	why:           "設定で選ぶ形と、足したものだけを比べる形は、仕様が増え、何が調べられたかも分かりにくい。利用者はまだ管理者だけなので、いま厳しくしても困る人がいない。#222 では、決定を書かない導入先にも同じ進め方を強いるとして配らなかったが、分かりやすさを優先する。決定のない前からの要件は、初期要件という 1 つの決定でまとめて指す。後から 1 件ずつ理由を考えると、本当の理由ではなくなりやすい"
	revisit_if:    "検査を通すためだけの決定が書かれたとき。または、管理者のほかに使う人が出たとき"
	depends_on:    ["REQ-cq9n", "SPEC-2r3z"]
}

nodes: "DEC-2mfq": {
	kind:          "Decision"
	title:         "最初にまとめて決めた要件のうち、決定がなかった 40 件は、初期要件とする"
	status:        "agreed"
	reversibility: "easy"
	why:           "2026-12-14 に、最初の要件 82 件をまとめて定義ファイルに移した。この 40 件は、そのとき要件ごとの理由を決定に残していない。後から 1 件ずつ考えて書くと、本当の理由ではなくなりやすいので、最初に決めた要件であることだけを残す"
	revisit_if:    "この中の要件の中身を変えるとき。変える理由は、別の決定に書く"
	depends_on: [
		"REQ-0tke", "REQ-1rkk", "REQ-2htc", "REQ-2sa6", "REQ-3qw6", "REQ-3rch", "REQ-4tqd", "REQ-5vp6",
		"REQ-8z88", "REQ-92ng", "REQ-92z5", "REQ-9rsr", "REQ-awsp", "REQ-bjh4", "REQ-bpjm", "REQ-bt3z",
		"REQ-drdf", "REQ-dzt8", "REQ-e3r2", "REQ-ezm9", "REQ-gkbh", "REQ-gvn8", "REQ-gzfh", "REQ-j8mc",
		"REQ-jczd", "REQ-jv5k", "REQ-kdzf", "REQ-kjyt", "REQ-mmw4", "REQ-ne7m", "REQ-nq55", "REQ-pap6",
		"REQ-qk5y", "REQ-qprx", "REQ-qqvf", "REQ-qw61", "REQ-rym2", "REQ-tv22", "REQ-v7k2", "REQ-vvf7",
	]
}

nodes: "DEC-w7pd": {
	kind:          "Decision"
	title:         "仕組みや手順を作る前に、ユーザーに何を約束するかを決める。進め方はスキル whyline-decide で配る"
	status:        "agreed"
	reversibility: "easy"
	why:           "検査で分かるのは、決めたことがコードまで届いているかだけで、決めた中身がよいかは分からない。リリースの説明文を書くスキル（#606）は、番号の上げ方と守るものを決めないまま案を作り始め、管理者が止めて方針（#610）を先に決めた。README に考え方だけを書く案は、開発者の AI が読むとは限らない。whyline-upstream に 1 段落足す案は、試すと、何を変えないと約束するかを聞かずに下書きまで進んだ。Issue に欄を足す案は、GitHub を使わない開発者に届かない。違反にする案は、十分に考えたかを機械で決められない"
	revisit_if:    "開発者が 3 回続けて途中でやめたとき、または、スキルがなくても、ユーザーへの約束を AI が先に聞くようになったとき"
}

nodes: "DEC-t8vn": {
	kind:          "Decision"
	title:         "whyline 自身では、製品のコードと開発用ツールは要点だけを読み、製品のテストと .gitignore は差分を読む"
	status:        "agreed"
	reversibility: "easy"
	why:           "管理者は差分を読まず、弱めた検査や変わった動きなどを並べた要点でマージを決める（管理者が決めた）。誤りは、前後に同じ入力を通す比較と、差分だけを読む別の AI で見つける。製品のテストを消す PR と、受け入れテストを .gitignore で隠す PR は、検査に合格して自動マージの候補になったので、差分を読む。合否を決める開発用のコードも差分を読む。dev/tasks/ のうち、合否に関わらないフォルダーは要点だけを読み、合否を決めるコードからは import しない。1 ファイルずつ書く案は、書き忘れるので選ばない。製品のコードは、誤りを止める検査がそろうまで自動マージに進めない"
	revisit_if:    "要点に載っていない漏れが 1 件見つかったとき。その種類の変更はすぐに差分を読む側へ戻し、要点に項目を足すか、差分を読み続けるかを管理者が選ぶ。項目を足したときは、漏れた PR をもう一度通し、載ることを確認してから要点に戻す"
	depends_on:    ["SPEC-pjre", "REQ-kkd8", "DEC-k3wr", "DEC-9wq4"]
}

nodes: "DEC-8zps": {
	kind:          "Decision"
	title:         "解説の検査と図を作る処理は、解説のスキルに入れて配り、whyline 自身も同じファイルを使う"
	status:        "agreed"
	reversibility: "easy"
	why:           "解説だけを使う人が、whyline も mise も入れずに済む。手順書と動かすファイルが同じタグで一緒に入るので、片方だけ古くならず、コマンドの名前もあとから変えられる。whyline のコマンドに足す案は、公開した名前が変えにくくなるので選ばない。使う部品は OS ごとに違い、大きいので、スキルには入れず、バージョンとハッシュを固定して、初めて使うときに npm からリポジトリの外へ取る。利用者のリポジトリには AI が動かせるファイルが増えるが、中身は固定したタグのもので、apm audit で確かめられる"
	revisit_if:    "通信できない環境で使えないという困りごとが 3 件出たとき、または同じ処理が whyline のコマンドにも要るようになったとき"
	depends_on:    ["DEC-vey2"]
}

nodes: "DEC-tf4b": {
	kind:          "Decision"
	title:         "機械が見分けられない段とつながりは、数を推測せず、作る人が書く所だと示す"
	status:        "agreed"
	reversibility: "easy"
	why:           "何が利用者に見えるかは製品ごとに違い、場所の名前から当てると、間違った数が正しく見える。テストも、見つからないときに 0 件と出すと、変わっていないと読まれる。利用者に分け方を書かせる案は、解説を 1 枚作る前に設定が要るので、最初は選ばない。全部の言語の依存を読む案は、言語ごとに部品が増えるので選ばない"
	revisit_if:    "同じリポジトリで、手で書いた段を 5 回以上直したとき、または別の言語の一覧がほしいという困りごとが 3 件出たとき"
	depends_on:    ["DEC-8zps"]
}
