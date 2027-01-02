package ledger

nodes: "GROUP-ynxh": {
	kind:  "Group"
	title: "定義ファイルと整合性検査"
	reqs:  ["REQ-gcs4", "REQ-mmw4", "SPEC-zs6k", "SPEC-ed56", "REQ-s4mk", "REQ-nwaz", "REQ-f8py", "REQ-cq9n", "SPEC-2r3z", "SPEC-xwdv", "REQ-m6vq", "SPEC-9nqe", "SPEC-5tdj", "SPEC-zdez", "SPEC-46rd", "SPEC-fk92", "SPEC-8wxb", "REQ-h2vc", "SPEC-e3mf", "SPEC-n2qg", "SPEC-4wd7", "REQ-wfs3", "REQ-29tc", "SPEC-v6tn", "SPEC-3xr7", "REQ-w6k2", "SPEC-t6kc", "SPEC-eqx7", "SPEC-v8wg", "SPEC-bst4", "SPEC-n3kx", "REQ-6v0f", "SPEC-7y50", "SPEC-fxz3", "SPEC-fg0f", "SPEC-h6pv", "SPEC-32hr", "SPEC-sp31", "SPEC-3qxr", "SPEC-rjm1", "SPEC-k9q0", "SPEC-j6pf"]
}

nodes: "SPEC-t6kc": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "名前が VIEW- と ID で始まる観点のファイル（.apm/skills/design-viewpoints/viewpoints/VIEW-xxxx.<名前>.md）を、whyline check はファイル名から観点としてグラフに加え、中身は読まない。観点を指す参照の扱いは REQ-nwaz に従う"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-nwaz"]
}

nodes: "SPEC-eqx7": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "status が top のアーキテクチャ特性どうしで rank が重なると、重なった特性がそれぞれ違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-v8wg": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "status が given_up のアーキテクチャ特性は、その特性を depends_on で直接指し、見直す条件（revisit_if）を持つ Decision がなければ違反になる。superseded の Decision は数えない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-bst4": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "status が top か guarded のアーキテクチャ特性で、checked_by に守らせる REQ・SPEC・VIEW が 1 つもなければ、その特性が違反になる。given_up の特性には求めない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-gcs4"]
}

nodes: "REQ-gcs4": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "定義ファイルに未定義の項目、型の誤り、書式に合わない ID があると、whyline check は違反を出す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-mmw4": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "決定の depends_on が循環していると違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-zs6k": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "agreed の決定から depends_on だけを辿り、agreed 以外の決定（superseded の決定も含む）に届くと違反になる。supersedes は辿らない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-ed56": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "決定の置き換えは、新しい決定の supersedes と古い決定の status（superseded）の両方に書く。片方だけなら違反にする。代わりの決定がなくやめるときも、やめた理由を書いた決定から supersedes で指す。supersedes で指した決定を、同じ決定の depends_on でも指すと違反にする"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-n3kx": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "status が provisional の Decision に、見直す条件（revisit_if）がないか、空か空白だけなら、その決定が違反になる。agreed と superseded の決定には求めない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-s4mk": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "SPEC（要件の文だけでは決まらない場面で、どうなるかを書く仕様）を、REQ と同じに確かめる。acceptance/ のファイル名と、実装待ちの印にある SPEC の ID を読み、REQ-f8py、REQ-8nye、実装の PR に許す印の削除を、SPEC にも同じに当てる。whyline query impact は SPEC も影響を受けるものとして並べ、req の欄に SPEC の ID を入れる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-nwaz": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "存在しない ID への参照は違反になる（定義ファイルの中と、受け入れテストのファイル名からの参照）"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-f8py": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "確かめ方が「テスト」の REQ に受け入れテストがないと違反になる。ただし、未決か自由の印（mark）がある SPEC と、SPEC がつながった REQ には求めない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-zdez": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "cue を実行できない、cue vet が定義ファイルの誤りを示さずに失敗した、書き出しに失敗した、git の基準が取れない、知らないサブコマンドや不正な引数を渡した、ledger/ がない、規則が id・message・fix のいずれかを返さない、検査の処理がシグナルで止まり終了コードを返さない、Node.js が whyline の必要とするバージョンより古い（SPEC-46rd）、のいずれかの場合は、評価できない（SPEC-fk92 の 2）を返し、合格にしない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-46rd": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "Node.js が、whyline の package.json の engines に書いた下限より古いとき、whyline guard 以外のコマンドは、評価できない（SPEC-fk92 の 2）を返し、必要なバージョンといまのバージョンを標準エラーに出す。whyline guard は、どの編集もコマンドも止めずに終了コード 0 で終わり、同じ 2 つのバージョンをエージェントに毎回知らせる（フックの出力の additionalContext）。SPEC-avk3、SPEC-7dhv、SPEC-hq6t で何も出力しないとした場面でも、この場合は例外として知らせる。下限と同じバージョンなら、いつもどおり動く"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-fk92": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "違反は 1 件を JSON 1 行（rule・verdict・id・message・fix）で出し、verdict は violation とする。終了コードが 0 か 1 のときは、最後に、件数をまとめた JSON 1 行を出す（中身は SPEC-rjm1）。終了コードが 2 のときは、この行を出さない。終了コードは 0（見つからず）・1（違反）・2（評価できない）のほかは返さない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-m6vq"]
}

nodes: "REQ-6v0f": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "whyline のコマンドを実行した人や AI は、その出力だけを読んで、何が起きたかと、次に何をすればよいかが分かる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-7y50": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline のどのコマンドも、標準出力には 1 行に 1 つの JSON だけを出す。ただし、人が読む文を引数で選んだとき（SPEC-92k8）は除く。標準エラーに文を出すのは、評価できないときの説明（SPEC-fxz3）と、補足の知らせだけにする。うまくいったときは、結果も次にすることも標準エラーに書かない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-fxz3": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline が評価できない（SPEC-fk92 の 2）で止まるときは、標準エラーに、起きたことと、次にすることを出す。次にすることには、実行するコマンドか、直すファイルか、付ける引数のどれかを書く。知らないコマンドのときは、使えるコマンドを並べる。ledger/ がないときは、whyline init の実行を書く"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-3qxr": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "定義ファイルの誤り（REQ-gcs4）は、nodes と pending に書いた ID ごとに、1 件の違反にまとめる。書式に合わない ID も、書いたとおりに違反の id に出す。message にはその ID の誤りをすべて並べ、使えない項目はその名前、足りない項目はその名前、使えない値は項目と値を書く。型が違う値、2 か所で食い違う値、ID の先頭に合わない kind も、使えない値に数える。値の候補が決まっている項目は、fix に候補を並べる。ID が分からない誤り（paths など）は、場所ごとに 1 件にする"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-fg0f": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline init は、作ったファイル（created）、すでにあって触らなかったファイル（kept）、次にすること（next_step）を持つ JSON 1 行を標準出力に出す。何も作らなかったときも 3 つとも出し、next_step には次に実行するコマンドを書く"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-h6pv": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "受け入れテストのファイルを読み込めずに終わったときの違反は、message にファイルのパスと、実行環境が示した理由を書く"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-32hr": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "REQ か SPEC に結び付く受け入れテストが失敗したときの違反は、message にその REQ か SPEC の文を入れる"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-sp31": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "比べる元のコミットに、同じ ID のテストがあり、実装待ちの印がなければ、そのテストは実装済みとみなす。実装済みのテストが失敗したときは、fix に実装待ちの印の案内を出さない。実装済みでないときと、比べる元が分からないときは、fix に、まだ実装していなければ実装待ちの印を置くことを書く。ただし、印がもうあるときは書かない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-rjm1": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline check と whyline test は、実装待ちの行、違反の行、件数をまとめた最後の 1 行（SPEC-fk92）の順に出す。最後の 1 行は、違反の行の数（violations）と、実装待ちの行の数（pending）を持つ。ほかに持つのは、whyline check では評価したルールの数（rules）、whyline test では結果が出たテストの数（tests）だけにする。数が 0 でも項目は出す。テストをまとめるグループと、飛ばしたテストは、tests に数えない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-k9q0": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline test が出す実装待ちの行は、message にテストの名前と失敗の理由を書く。どちらも改行を空白に変え、理由は 200 字を超える分を切る。テストの名前は切らない。違反の行では、理由を切らない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "SPEC-j6pf": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline test は、同じファイルの実装待ちのテストが 2 件以上、同じ理由で失敗したとき、その分を 1 行にまとめる。理由は、SPEC-k9q0 のとおりに改行を変えて 200 字で切ったあとの文で比べる。message には、まとめた件数、ファイルの中で先に出た 3 件までのテストの名前、理由を書く。理由の違うテストと、違反の行はまとめない。最後の 1 行（SPEC-rjm1）では、まとめた行を pending に 1 件と数え、tests にはテストを 1 件ずつ数える"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-6v0f"]
}

nodes: "REQ-h2vc": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "変更の影響を受ける要件とテストが、直す前に分かる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-xwdv": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "確認の方法（verify）に選べるのは、test と manual だけとする。whyline check は、定義ファイルに rule と書かれていれば、REQ-gcs4 に従って違反にし、test か manual に変えるよう直し方で案内する。利用者のリポジトリの rules/ にあるルール（.rq）は、ファイル名も中身も読まない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-f8py"]
}

nodes: "SPEC-8wxb": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline check と whyline route は、mise.toml、package.json、.claude/settings.json、.codex/hooks.json、.codex/config.toml のどれかの中身を読み解けずに評価できない（SPEC-fk92 の 2）とき、そのファイルを、比べる 2 つの版のどちらかと合わせて「版:パス」の形で標準エラーに出す。版は、基点なら基点のコミットの ID、いまの変更なら HEAD とし、そのまま git show に渡せる"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-e3mf": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline query impact <ID> は、指定した ID から影響を受ける REQ と、その受け入れテストを列挙する。影響を受ける REQ は起点の種類ごとに次のとおり。GOAL：その GOAL を goal に持つ REQ と、after でその GOAL の後に来る GOAL の REQ。GROUP：その GROUP の reqs に並ぶ REQ。REQ：その REQ 自身。DEC：deferred_by でその DEC を指す GOAL の REQ と、depends_on でその DEC を参照するものから辿った REQ"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-h2vc"]
}

nodes: "SPEC-n2qg": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline query impact <ID> は、影響を受ける REQ を 1 行に 1 件の JSON {\"req\": REQ の ID, \"tests\": [受け入れテストのパス]} で、REQ の ID の順に出し、終了コード 0 で終わる。影響を受ける REQ がなければ何も出さずに 0 で終わる。受け入れテストのパスは acceptance/ の下で名前が REQ の ID と . で始まるものを、名前の順に並べる。指定した ID が定義ファイルにないときは評価できない（終了コード 2）"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-h2vc"]
}

nodes: "SPEC-4wd7": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline query impact は、SPEC-e3mf で挙げた要件と仕様から先を、新しく見つからなくなるまでたどり、次の仕様も挙げる。挙げた要件に serves でつながる仕様と、挙げた要件か仕様の番号を文に書いている仕様"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-h2vc"]
}

nodes: "REQ-wfs3": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "規則ごとに合格と違反のフィクスチャが 1 つずつなければ落ちる。違反のフィクスチャで赤くならない規則と、同じ ID の受け入れテストがない規則も落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-29tc": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline test は、受け入れテストのファイルが最後まで動いたことを確かめられなければ、そのファイルの終了コードが 0 でも違反にし、ファイルのパスを示す。読み込みやテストの途中で終わったときと、テストが 1 件もないときを含む。実装待ちの印があっても違反にする"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-v6tn": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline test は、受け入れテストのファイルに飛ばしたテスト（Node.js の skip か todo）が 1 件でもあれば違反にし、ファイルとテストの名前を示す。describe ごと飛ばしたときは、describe の名前を示す。飛ばす理由が書いてあっても、実装待ちの印があっても違反にする。直し方には、テストを動かすことと、実装待ちなら ledger/pending に印を付けることを書く。決まった環境でしか動かないテストも飛ばさず、その環境で whyline test を実行する"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye"]
}

nodes: "SPEC-3xr7": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "同じ条件で定義ファイルの REQ の件数を倍にしたとき、whyline check が使う CPU 時間は 2.5 倍を超えない。件数ごとの時間は 3 回の計測の中央値を使う"
	verify:    "test"
	category:  "quality"
}

nodes: "REQ-w6k2": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline check の標準出力・標準エラー・終了コードは同じコミットなら一致する。実行回数、時刻、作業フォルダの場所、ファイルを作る順番、時間帯、言語に依存せず、作業ツリーも変えない"
	verify:    "test"
	category:  "quality"
}

nodes: "GROUP-qv2f": {
	kind:  "Group"
	title: "変更のレビューの区分と `whyline guard`"
	reqs:  ["SPEC-pjre", "SPEC-6edn", "SPEC-92k8", "REQ-v6hr", "REQ-w3ny", "SPEC-8vhv", "REQ-kkd8", "SPEC-2cmn", "SPEC-4vjv", "SPEC-3a8s", "REQ-2vgv", "REQ-8nye", "SPEC-avk3", "SPEC-7dhv", "REQ-j9tf", "SPEC-hq6t", "SPEC-k602", "SPEC-2g45", "SPEC-b8mt", "SPEC-p8th", "REQ-x7kd", "SPEC-3aqd", "SPEC-8x8h", "SPEC-r6pj", "SPEC-zvpj", "SPEC-y9eb", "REQ-695g", "SPEC-c8zs"]
}

nodes: "SPEC-pjre": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、基点から HEAD までの差分のパスだけから、パスごとの読み方と、レビューの区分を 1 つ決める。読み方は重い順に「差分を読む」「要点を読む」「ずれだけ見る」で、paths.cue の reads に書いた先頭のうち、いちばん長く当たるものの値にする。どの先頭にも当たらないパスは「差分を読む」にする。SPEC-2cmn で検査側に加えるファイルは、「ずれだけ見る」に当たっても「差分を読む」にする。基点と HEAD の両方の reads で調べて重いほうを採り、移動は元と先の両方のパスを数える。レビューの区分は、パスごとの読み方のうちいちばん重いものにする。REQ-8nye で実装の PR に許す実装待ちの印の削除は数えない。数えるパスがなければ「ずれだけ見る」にする。差分の大きさでは変えない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-w3ny", "REQ-kkd8", "REQ-v6hr"]
}

nodes: "SPEC-6edn": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、区分を route、理由の一覧を reasons、読み方ごとのパスを reads に入れた JSON 1 行だけを出し、終了コード 0 で終わる。区分は「差分を読む」を diff、「要点を読む」を summary、「ずれだけ見る」を drift とする。reads は diff、summary、drift の 3 つの配列を持ち、数えたパスを、その読み方の配列に 1 回ずつパスの順に入れる。理由は、その区分になったもとのパスを含む文にする。基点は whyline check と同じく --base で指定でき、見つからなければ評価できない（終了コード 2）"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w3ny", "REQ-v6hr"]
}

nodes: "SPEC-92k8": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline route に --text を付けると、SPEC-6edn の JSON の代わりに、レビューの区分の名前（「差分を読む」「要点を読む」「ずれだけ見る」のどれか 1 つ）と、JSON の reasons にある理由のすべてを、人が読む文で標準出力に出す。--base と一緒に使え、終了コードと、評価できないときの振る舞いは変わらない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-d5fk", "REQ-v6hr"]
}

nodes: "REQ-w3ny": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "PR のコミットごとに、レビューの区分とその理由を、PR を見る人に分かる所に出す"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-8vhv": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "GitHub では、REQ-w3ny の区分と理由を必須のステータスに、区分を PR のラベルに出す"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w3ny"]
}

nodes: "REQ-kkd8": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "レビューの区分が「ずれだけ見る」で、検査がすべて合格し、意図のずれの候補が 1 件も残っていない PR だけを自動でマージする。自動マージは区分を出したコミットにだけ効き、そのあとに push したコミットには効かない"
	verify:    "manual"
	category:  "function"
}

nodes: "SPEC-3aqd": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、SPEC-6edn の JSON に、変更の種類の一覧を kinds として足す。種類は「製品」を product、「仕様」を spec、「開発」を development とする。差分のパスが paths.cue の kinds で product に当たれば製品、spec に当たれば仕様、どちらにも当たらなければ開発で、当て方は paths と同じにする。消したパスは基点の kinds、足したパスは HEAD の kinds、両方にあるパスは両方の kinds で決める。REQ-8nye で実装の PR に許す実装待ちの印の削除は数えない。当たった種類をすべて、product、spec、development の順に 1 回ずつ並べ、差分がなければ空の配列にする"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-8x8h": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths か kinds に書いた先頭のうち、最初のフォルダーは HEAD にあるのに HEAD のどのファイルにも当たらないものは、先頭ごとに違反になる。最初のフォルダーがまだない先頭と、ルートのファイルを指す先頭は、当たらなくても違反にしない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-zvpj": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths に 1 行でも書いてあるとき、HEAD のファイルのうち paths のどの先頭にも当たらないものは違反になる。違反は最初のフォルダーごとに 1 件、ルートのファイルはファイルごとに 1 件とし、paths に足す行と、5 つの分類の選び方を案内する。whyline init の雛形の paths は、README.md、.github/、package-lock.json など、多くのリポジトリにあるファイルを分類しておく"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-2cmn": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "検査側のパスと実装側のパスを同じ差分で触ると違反になる。検査側は paths.cue の check・hard・contract に当たるパス。mise のタスク、package.json の scripts から呼ばれるファイルと、受け入れテストが import したり読んだりするファイルも検査側に数える。ただし、paths.cue で impl に当たるファイルは、そこから使われても実装側のまま数える。どちらの側にも数えないものは SPEC-y9eb、SPEC-c8zs、SPEC-4vjv に書く。フックの設定から呼ばれるファイルは REQ-2vgv で数える"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye", "REQ-2vgv", "REQ-695g"]
}

nodes: "SPEC-4vjv": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "SPEC-2cmn は、ワークフローの run: 行から呼ばれるファイルを、それだけでは検査側に数えない。検査側に数えたいファイルは、paths.cue に check か hard と書く"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye"]
}

nodes: "SPEC-3a8s": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline check は、定義ファイルを読めて評価できたとき、違反の有無によらず、コミットの範囲で調べる検査（SPEC-2cmn、SPEC-8x8h、SPEC-zvpj）が見た範囲を標準エラーに出す。範囲は、基点のコミットの ID と HEAD のコミットの ID で示し、コミットしていない変更はこの検査に入っていないことを添える。コミットしていない変更があるかどうかで、この文は変わらない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-m6vq"]
}

nodes: "REQ-2vgv": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "フックの設定から呼ばれるファイルも、SPEC-2cmn の検査側に数える。読む設定は .claude/settings.json、.codex/hooks.json、.codex/config.toml の 3 つ。フックの command と args の中の語のうち、リポジトリのファイルのパスと同じものを、呼ばれるファイルとする。語が変数やコマンドの結果で始まり / が続くとき（$CLAUDE_PROJECT_DIR/ など）は、その / のあとを比べる。設定を読めないときは、評価できない（SPEC-fk92）"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-8nye": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "受け入れテストと規則は実装より先の PR で入る。実装待ちの印（pending）がある REQ の違反は「実装待ち」として通し、印を消した時点から止める。実装待ちのテストも型検査と実行は行い、失敗していることを求める。実装待ちなのに通ったテストは違反になる。実装待ちとその解除は REQ ごとに行い、既存の REQ を広げる変更は新しい REQ として加える。CI とローカルは、実装待ちを理解する同じ検査を呼ぶ。実装の PR が実装待ちの印に対してできるのは、印を消すことだけ"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-y9eb": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "SPEC-2cmn は、paths と kinds の行だけを書いた ledger/paths.cue の変更が次の行に限られるとき、検査側に数えない。(1) 足す行：基点でその場所に分類がないか free で、足しても基点のどのファイルの分類も変わらないもの。(2) 消す行：HEAD でその先頭に当たるファイルがないもの。消したファイルの側は、基点の分類で決める。whyline guard は ledger/paths.cue の編集をどちらの側にも数えず、止めない。whyline route の区分は変えず、足した行の先頭と分類を理由の一覧の最初に出す"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye"]
}

nodes: "REQ-695g": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "SPEC-2cmn の違反の fix は、その差分を何回に分け、どのファイルと paths.cue のどの行を、どの順で main に入れるかを示す。示した順に入れると、どの回も違反にならず、すべて入れると元の差分と同じになる"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-c8zs": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "SPEC-2cmn は、ファイル名そのものを paths.cue に free と書いたファイルを、mise のタスク、package.json の scripts、受け入れテストから使われていても、検査側に数えない。docs/ のようなフォルダーの free に当たるファイルは、使われていれば検査側に数える"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye"]
}

nodes: "SPEC-avk3": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex の PreToolUse フックから呼ばれる whyline guard が、ブランチが検査側か実装側（SPEC-2cmn）の片方だけに触っているとき、逆の側のファイルの編集を実行の前に拒否し、パスと理由を返す。1 回の編集で両方の側に触るときも拒否する。触った側は、手元にある PR の基点からの差分と、コミットしていない変更から数え、基点を取りに行かない。パスはリンクをたどった実体で、paths.cue の分類だけから判定する。free のパス、分類のないパス、リポジトリの外、REQ-8nye で実装の PR に許す印の削除は止めない。ledger/paths.cue の編集は SPEC-y9eb に従う。判定して止めないときは何も出力しない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-8nye"]
}

nodes: "SPEC-7dhv": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline guard は、PreToolUse の呼び出しを読み解けないか、編集を止めるか（SPEC-avk3）を判定できないとき、止めずに、終了コード 0 で、理由をエージェントに毎回知らせる（フックの出力の additionalContext）。許可や拒否の答えは付けない。判定が要らない編集（free のパス、分類のないパス、リポジトリの外）では、基点が手元になくても何も出力しない。標準入力が JSON でないなど PreToolUse の呼び出しと分からないときと、guard が途中で落ちたときは、理由を標準エラーに出して終了コード 1 を返す"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "REQ-j9tf": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "プロジェクトが禁じたコマンドを、エージェントは実行できない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-hq6t": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex の PreToolUse フックから呼ばれる whyline guard が、シェルのコマンドを、プロジェクトの選んだルールが拒否するとき、実行の前に理由を付けて拒否する。ルールは PR の比較元のコミットの policy/ にある Rego で、package policy の deny が返した文字列を理由としてすべて返す。前に付くコマンドのあと、別のシェルに渡した文字列、コマンド置換の中で実行されるコマンドも判定に渡す（SPEC-k602）。policy/ がなければ何も出力しない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-c4wn": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline check は、policy/ がないとき、標準エラーに「コマンドのルール（policy/）：なし」と出す。policy/ があれば出さない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-k602": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline guard は、シェルのコマンドを読み解き、次の項目を持つ JSON をルールの input として渡す。項目は足すだけにし、名前か意味を変えるときは version を上げる。version：1。tool：shell。text：打たれた文字のまま。commands：実行されるコマンドの一覧。problems：読み解けなかった理由の一覧。commands の 1 件が持つ項目は、argv（前に付くコマンドを除いた本体。先頭はパスを外した名前）、cwd（動く場所。前の cd を反映する）、via（前に付いたコマンド。外側から順に argv を持つ）、args_from_stdin（残りの引数が標準入力で決まるか）、dynamic（実行時に決まる語の、argv での位置）、outside（作業フォルダーの外を指す引数）、git（git のときだけ。subcommand と、その後ろの args）"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-2g45": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline guard は、引数が作業フォルダーの外を指すか（SPEC-k602 の outside）を、シンボリックリンクをたどった実体の場所で決める。途中のフォルダーがリンクなら、その先で見る。最後の要素がリンクで、末尾に / がなければ、消えるのはリンクだけなので、リンクの置き場所で見る。まだないパスは、ある所までたどって見る。作業フォルダーをリンクの名前で開いていても、実体で比べる"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-x3st": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline guard は、次の書き方で実行されるコマンドも、ルールの input の commands に入れる（SPEC-k602）。前に付くコマンドは、env、sudo、timeout、xargs、rtk、nohup、nice、command、exec、mise exec（mise x とも書く。exec の前に mise のオプションを付けてもよい）。文字列で受け取るコマンドは、sh と bash の -c、eval、mise exec の -c。調べるだけの command -v と command -V は、後ろのコマンドを入れない。mise の -C で移る場所は cwd に反映する。引数の先頭にある $HOME と \"$HOME\"（${HOME} も同じ）は、~ と同じくホームフォルダーとして、outside に入れるかを決める。シングルクォートの中は名前のまま扱う。このほかの書き方では、中のコマンドを見落とすことがある"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-b8mt": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "キットは、推奨のルールを package whyline.shell に 1 つずつ配る。git_force_push は強制 push、git_reset_hard は git reset --hard、git_clean は git clean、rm_rf_outside は作業フォルダーの外の rm -rf を拒否する。--force-with-lease を付けた push と、消さずに一覧を出す git clean -n は拒否しない。プロジェクトは policy/ に 1 行ずつ書いて選び、選ばなかったルールは効かない。中身はプロジェクトに写さず、キットから読む"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-j9tf"]
}

nodes: "SPEC-p8th": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "コマンドのルールを選んだのに、OPA がない、比較元のコミットが手元にない、ルールを評価できない、のいずれかのとき、whyline guard はコマンドを止めず、終了コード 0 で、理由をエージェントに毎回知らせる（フックの出力の additionalContext）。比較元のコミットが手元にないときは、作業フォルダーに policy/ があれば選んだものとして扱う。whyline check は、作業フォルダーの policy/ を評価できないか、キットにない推奨のルール（SPEC-b8mt）を選んでいれば、評価できない（SPEC-fk92 の 2）を返す"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq", "REQ-j9tf"]
}

nodes: "REQ-x7kd": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex の PostToolUse フックが、ファイルの編集の直後に検査を走らせ、違反と直し方をエージェントに返す。止めるのではなく知らせるだけで、1 回 2 秒以内に終わる。フックが動かない環境のために、AGENTS.md にも同じ手順を書く"
	verify:    "test"
	category:  "function"
}

nodes: "GROUP-71xh": {
	kind:  "Group"
	title: "ツールの契約と配布"
	reqs:  ["REQ-ndrt", "SPEC-q7vt", "SPEC-tbfe", "REQ-amv5", "REQ-bet8", "REQ-38cs", "REQ-j0fd"]
}

nodes: "REQ-bet8": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "whyline init が置く mise.toml は、init を実行した whyline と同じバージョンを、GitHub Release から入れるように指定する。whyline の Release で公開されたファイルだと GitHub の証明で確認できないものは、入れずに失敗する設定にする。この設定が使えない古い mise では、必要な mise のバージョンを示して止まる"
	verify:    "test"
	category:  "constraint"
}

nodes: "REQ-38cs": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "実行した whyline のバージョンと、apm.lock.yaml に記録された whyline のスキルとフックのバージョンが違えば、whyline check の違反になる。違反には両方のバージョンと、そろえるために直すファイルを示す。apm.lock.yaml がないか、whyline の記録がなければ、違反にしない。apm.lock.yaml を読めなければ、評価できない（SPEC-fk92）"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-j0fd": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "apm.lock.yaml に whyline の記録があり、AGENTS.md に APM が書き込む範囲の目印（apm:start と apm:end）があるとき、その範囲に、実行した whyline が配る約束の文がなければ、whyline check の違反になる。違反には、約束を新しくするコマンドを、動かす順番どおりに示す。目印がなければ違反にしない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-ndrt": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "どのツールも meta でカテゴリーを 1 つ宣言し、実行時の権限はカテゴリーから決まる。ツールが別のツールを import すると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-q7vt": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "ツールのカテゴリーは guard、check、derive、query、generate、effect、glue の 7 つにする。Node.js の権限でツールに許すものは、カテゴリーごとに次のとおりとし、これより広げない。guard・check・derive・query は、作業中のリポジトリとキットの読み取りと、子プロセスの起動だけ。generate は、それに加えて、作業中のリポジトリの中への書き込み。effect は、どれも許さない。glue は、利用者のテストを動かすので制限しない"
	verify:    "test"
	category:  "constraint"
	serves:    ["REQ-ndrt"]
}

nodes: "SPEC-tbfe": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "マージを止める判定をするコード（L1）が合計 300 行を超えると落ちる。L1 は、コマンドの起動元（src/main.ts）と、カテゴリーが check か guard のツールの本体とする。ほかのツールと共有のコードには上限を付けず、行数を場所ごとに記録する。AGENTS.md が 60 行を超えても落ちる"
	verify:    "test"
	category:  "quality"
}

nodes: "REQ-amv5": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "別のリポジトリにバージョンを固定して入れると whyline check が動く。そのリポジトリを別の端末や CI に複製しても、リポジトリにコミットした内容だけで、同じバージョンの whyline を入れられる。スキルとフックは APM の lockfile と一致しなければ落ちる"
	verify:    "manual"
	category:  "function"
}

nodes: "GROUP-q5at": {
	kind:  "Group"
	title: "計測"
	reqs:  ["REQ-vvf7"]
}

nodes: "REQ-vvf7": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "inconsistency の Issue テンプレートが「捕まえるべきだった検査」と「関わる ID」を必須にし、mise run metrics が 3 つの指標を週ごとに出す。3 つの指標は、漏れた不整合（inconsistency ラベルの Issue の件数）、止めすぎ（gate-override ラベルを付けてマージした PR の数）、重さ（whyline check と mise run check の所要時間）"
	verify:    "manual"
	category:  "function"
}

nodes: "GROUP-m6nf": {
	kind:  "Group"
	title: "雛形とスキル"
	reqs:  ["REQ-mvyg", "REQ-csb2", "REQ-d5fk", "SPEC-c7ht", "SPEC-80xn", "SPEC-ppab", "SPEC-b2ks", "SPEC-n6vc", "REQ-pap6", "REQ-w9qt", "SPEC-5wnr", "REQ-tv22", "REQ-bt3z"]
}

nodes: "REQ-mvyg": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "空のリポジトリで whyline init を実行すると雛形が置かれ、何も足さずに mise run check が通る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-csb2": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline init を実行したリポジトリの mise run check は、受け入れテストも実行し、失敗したテストと、通ったのに残っている実装待ちの印を違反として止める。実装待ちのテストを調べる TypeScript がないときは、入れるコマンドを示して止まる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-d5fk": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline init を実行したリポジトリでは、手元と同じ検査と、検査が通った変更のレビューの区分の表示を、コードを置くサービスの種類に頼らず、どの CI でも手元でも同じに動かせる。検査が落ちた変更には区分を出さない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-c7ht": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline init を実行したリポジトリの mise run ci は、手元と同じ mise run check を動かし、通ったときだけ、レビューの区分とその理由を標準出力に出す。検査が落ちたら、標準出力には何も出さず、失敗で終わる。検査の出力は標準エラーに出す。コードを置くサービスの種類には頼らず、どの CI でも手元でも同じに動く"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-d5fk"]
}

nodes: "SPEC-80xn": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline init が GitHub 用に置く .github/workflows/check.yml は、PR を出すたびに mise run ci（SPEC-c7ht）を動かし、合否を PR に出す。標準出力に出た区分と理由は、実行結果の要約に足す。動くきっかけは pull_request だけ、権限は contents の読み取りだけにする。使う action はどれもコミットの SHA で固定する。履歴をすべて取り出し、npm ci のあとに mise run ci を 1 回動かす。検査と区分の処理は、このファイルに書かない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-d5fk"]
}

nodes: "SPEC-ppab": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline init を実行したリポジトリの mise run check と mise run ci は、環境変数 CHECK_BASE にコミットがあれば、それと比べた差分で検査と区分を決める。なければ、手元の設定にある下のブランチ（SPEC-b2ks）か、main との共通の祖先と比べる。whyline init が GitHub 用に置く設定は、PR をマージする先のコミットを CHECK_BASE に渡す。PR を積んでも、下の PR の変更を数えないためである"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-at3w"]
}

nodes: "SPEC-b2ks": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "PR を積むとき、上のブランチごとに、下のブランチの名前を Git の設定 branch.<上のブランチ>.whylineBase に書ける。書いてあれば、whyline check、whyline route、whyline test と、編集の前後のフック（SPEC-avk3、REQ-x7kd）は、main の代わりに下のブランチと比べる。--base があれば、そちらを使う。設定がないとき、下のブランチが手元にないとき、下のブランチの先頭のコミットが main に入っているときは、main と比べる。コマンドを止めるルール（SPEC-hq6t）は、この設定があっても main の policy/ を読む"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-at3w"]
}

nodes: "SPEC-n6vc": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline init は、--ci で選んだサービスの CI の設定を置く。使える値は github と none で、付けなければ github と同じにする。none なら CI の設定だけを置かない。ほかの値なら、使える値を標準エラーに出し、何も置かずに終了コード 2 で終わる。選んだ値は残さず、再実行のときも、そのとき付けた --ci で決める"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-d5fk"]
}

nodes: "REQ-pap6": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline init を再実行すると、init が置くファイルのうち、なくなったものだけを、init が置く中身で戻す。残っているファイルは、人が書いたもの（定義ファイルの中身、paths.cue、src）も含めて変えない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-w9qt": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline が配る lint・依存・型の設定は、利用者のリポジトリにコピーせず、配られた設定を読み込む薄いファイルで使う。どれを使うかは利用者が選ぶ。whyline のバージョンを上げると、選んだ設定のルールが更新される"
	verify:    "test"
	category:  "constraint"
}

nodes: "SPEC-5wnr": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "キットの 3 層の見本を使う製品で、lint か依存の設定に指定したフォルダーが 1 つでも見つからなければ、その検査は失敗し、見つからないフォルダーの名前を出す"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-w9qt"]
}

nodes: "REQ-tv22": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "スキルが案内する whyline と mise のコマンドは、すべて実在する"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-bt3z": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "立ち上げスキルに従うと、空のリポジトリが「雛形があり、最初の GOAL と REQ が定義ファイルにあり、検査が通る」状態になる"
	verify:    "manual"
	category:  "function"
}

nodes: "GROUP-ew8p": {
	kind:  "Group"
	title: "続きの計画"
	reqs:  ["REQ-v7k2", "REQ-7rj7", "REQ-t5kd", "SPEC-m3vy", "SPEC-gw3j", "SPEC-h7cn", "REQ-w4nc", "SPEC-h9rd", "SPEC-g3wd", "SPEC-g7rp", "SPEC-d5cn", "SPEC-d6aq", "REQ-qprx", "SPEC-7hcx", "SPEC-m8kt", "SPEC-r5ye"]
}

nodes: "REQ-v7k2": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "後の段階は planned の GOAL として定義ファイルにあり、先行する GOAL と入口の条件を持つ。持たなければ形の違反になる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-7rj7": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "GOAL の need の欄に、誰が何に困り、何を得たいかを書ける。省いても違反にしない"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-gw3j": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "whyline query roadmap が、完了条件を満たした active の GOAL、先行する GOAL の status がすべて done の planned の GOAL、見直し条件（revisit_if）を持ち、置き換え済み（superseded）でない決定を一覧する。完了条件を満たしたとは、GOAL の done_when に並ぶ REQ のどれにも実装待ちの印がなく、そのうち verify が manual の REQ がすべて同じ GOAL の confirmed にあることをいう。done_when のない GOAL は完了条件を満たさない。1 行に 1 件の JSON {\"next\": \"finish\" | \"start\" | \"revisit\", \"id\": ID} を、finish、start、revisit の順、同じ next の中は ID の順に出し、終了コード 0 で終わる"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-qprx"]
}

nodes: "SPEC-d6aq": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "active の GOAL が 1 つもなく、先行がすべて done の planned の GOAL が残っているとき、その GOAL に見送りの決定（DEC）がなければ違反になる。見送りの決定が superseded なら、見送りの記録がないものとして扱う"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-7hcx": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "status が done の GOAL が完了条件（SPEC-gw3j）を満たさなければ、その GOAL の違反になる。dropped の GOAL と、完了条件を満たした active の GOAL は違反にしない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-m8kt": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "GOAL の完了条件（SPEC-gw3j）は、done_when に並ぶ要件に serves でつながる仕様も見る。どれか 1 つに実装待ちの印があるか、verify が manual で同じ GOAL の confirmed にないものがあれば、完了条件を満たさない。SPEC-7hcx も同じ条件で見る。mark のある仕様は、この条件では見ない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-qprx"]
}

nodes: "SPEC-r5ye": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "未決（mark が undecided）の仕様が残る GOAL は、完了条件（SPEC-gw3j）を満たさない。見るのは、goal がその GOAL の仕様と、done_when に並ぶ要件に serves でつながる仕様。status が done なら SPEC-7hcx の違反にし、決める Issue の番号を fix に出す。active の間は違反にしない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-qprx"]
}

nodes: "REQ-t5kd": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "GOAL に、要件の文から読み取れない使われ方と、次に増えるもの・増やさないものを書ける。書いたものは、作業を始める AI エージェントに渡る"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-m3vy": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "GOAL の usage に使われ方を 4 件まで、direction に、その GOAL で増えるものと増やさないものを 3 件まで書ける。1 件は、文の text、出どころの source、人が確認したことを示す confirmed からなり、text と source は必ず書く。confirmed は true だけを書け、省いたものは未確認とみなす。usage も direction も、省いても違反にしない"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-t5kd"]
}

nodes: "SPEC-h7cn": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline query roadmap は、SPEC-gw3j の一覧の前に、開発の前提を 1 行に 1 件の JSON で出す。next を \"context\"、id を GOAL の ID とし、active の GOAL は need・usage・direction、done の GOAL は usage、planned の GOAL は direction を、定義ファイルに書いた形のまま入れる。書いていないフィールドは省き、入れるものがない GOAL の行は出さない。行は ID の順に並べる"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-t5kd", "REQ-qprx"]
}

nodes: "REQ-w4nc": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "次の 4 つを 1 件ずつ、定義ファイルを直接読まずに、ほかのツールが読める形で受け取れる。要件と仕様の、いまの状態（実装待ち、確かめるテストがある、人の確認待ちなど）と、やることが残っているか。目的（GOAL）の、題名と状態と、先に終える目的。グループ（GROUP）の、題名と、入っている要件と仕様。決定（DEC）の、題名と状態と理由と、関係する要件や仕様など"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-h9rd": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline query requirements は、定義ファイルの REQ と SPEC を 1 行に 1 件の JSON で、ID の順に出し、終了コード 0 で終わる。項目は、id、kind、goal、statement、state、done、tests（受け入れテストのパス）、specs（serves でその REQ を指す SPEC の ID）の 8 つで、空でも省かない。state は、次の順で最初に当てはまるもの。pending：実装待ちの印がある。undecided：mark が undecided。confirmed：verify が manual で、どれかの GOAL の confirmed にある。manual：verify が manual で、confirmed にない。tested：受け入れテストがある。may：mark が may。specs：自分のテストはなく、specs に mark が may でない SPEC がある。untested：どれでもない。done は、state が tested、confirmed、may、specs のどれかで、かつ、specs にある SPEC の state がすべて tested、confirmed、may のどれかなら true、ほかは false。テストは動かさない。done はテストの合格を表さないことを、標準エラーに毎回書く"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w4nc"]
}

nodes: "SPEC-g3wd": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline query goals は、定義ファイルの GOAL を 1 行に 1 件の JSON で、ID の順に出し、終了コード 0 で終わる。項目は、id、title、status、after の 4 つ。status は、定義ファイルに書いた値（planned、active、done、dropped）をそのまま出す。after は、先に終える GOAL の ID を、定義ファイルに書いた順に並べた配列で、先に終える GOAL がなければ空の配列にする。要件が 1 件もない GOAL と、dropped の GOAL も出す"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w4nc"]
}

nodes: "SPEC-g7rp": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline query groups は、定義ファイルの GROUP を 1 行に 1 件の JSON で、定義ファイルに書いた順に出し、終了コード 0 で終わる。GROUP を書いたファイルが 2 つ以上あれば、ファイル名の順に並べる。項目は、id、title、reqs の 3 つ。reqs は、グループに入っている REQ と SPEC の ID を、定義ファイルに書いた順に並べた配列で、1 件も入っていなければ空の配列にする"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w4nc"]
}

nodes: "SPEC-d5cn": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "whyline query decisions は、定義ファイルの DEC を 1 行に 1 件の JSON で、ID の順に出し、終了コード 0 で終わる。項目は、id、title、status、why、depends_on の 5 つ。status は、定義ファイルに書いた値（agreed、provisional、superseded）をそのまま出す。depends_on は、定義ファイルに書いた ID を書いた順に並べた配列で、種類（GOAL、REQ、SPEC、DEC など）で絞らず、1 件もなければ空の配列にする。superseded の DEC も出す"
	verify:    "test"
	category:  "interface"
	serves:    ["REQ-w4nc"]
}

nodes: "REQ-qprx": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "セッション開始時のフック（Claude Code と Codex）が、roadmap の結果を毎回出す"
	verify:    "manual"
	category:  "interface"
}

nodes: "GROUP-0439": {
	kind:  "Group"
	title: "宣言と抽出"
	reqs:  ["REQ-0tke", "REQ-1rkk", "REQ-26ed", "SPEC-85te", "REQ-2htc", "REQ-2sa6", "REQ-3k90", "REQ-3qw6", "REQ-5y0y", "REQ-629a"]
}

nodes: "REQ-0tke": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "defineWorkflow の遷移は REQ の ID を持つ。持たない宣言は型エラーになる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-1rkk": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "defineExtensionPoint は DEC の ID と契約（各種類が満たす検査関数）を持つ。持たない宣言は型エラーになる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-26ed": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "whyline check は、defineWorkflow か defineExtensionPoint を使うモジュールの domain を読み込み、Workflow・State・Transition・ExtensionPoint・Variant をグラフに加える。抽出結果はリポジトリに保存しない。読み込みはリポジトリの読み取りだけを許した権限で走り、通信、書き込み、子プロセスの起動はできない。Node.js の権限フラグは通信を止めないので、通信の禁止は CI では OS の隔離（コンテナやネットワーク名前空間）で保証する。製品の domain は型を剥がすだけで読めるよう、erasableSyntaxOnly と拡張子つきの相対 import で書く"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-85te": {
	kind:      "Spec"
	goal:      "GOAL-m483"
	statement: "手元の実行でも、REQ-26ed の読み込みの通信を止めるか。止めるなら、Node.js の権限と OS の隔離のどちらを使うか"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-26ed"]
	mark:      "undecided"
	issue:     381
}

nodes: "REQ-2htc": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "domain を読み込めないときは「評価できない」を返し、合格にしない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-2sa6": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "状態の型は domain の外では組み立てられない（外で値を作ると型エラー）"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-3k90": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "遷移の関数は同期で純粋である。defineWorkflow を使うモジュールの domain で async、時刻、乱数、I/O を使うか、I/O のモジュールを import すると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-3qw6": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "保存先への口（ポート）は load と save のほか、名前と REQ の ID を持つ問い合わせだけを持てる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-5y0y": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "whyline init workflow <モジュール> が、宣言・遷移のテスト・ポートの雛形を置き、そのまま検査が通る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-629a": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "whyline query structure <モジュール> が、状態・遷移・拡張点・結び付く REQ と DEC を文章で返す"
	verify:    "test"
	category:  "function"
}

nodes: "GROUP-0d86": {
	kind:  "Group"
	title: "構造の規則"
	reqs:  ["REQ-3rch", "REQ-43k0", "REQ-47v0", "SPEC-bg32", "SPEC-w3h1"]
}

nodes: "REQ-3rch": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "初期状態から辿り着けない状態、終了状態へ辿り着けない状態は違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-43k0": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "拡張点が持つ種類による分岐を、その拡張点の外に書くと落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-47v0": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "あるモジュールの状態名や種類名を、別のモジュールが文字列で直書きすると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-bg32": {
	kind:      "Spec"
	goal:      "GOAL-m483"
	statement: "REQ-47v0 の検査は、比較と case の値に現れる文字列だけを対象にする。代入やログに現れる文字列は対象にしない"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-47v0"]
}

nodes: "SPEC-w3h1": {
	kind:      "Spec"
	goal:      "GOAL-m483"
	statement: "REQ-47v0 の検査は、文字列と比べている値の型や判別キーまで見て、状態名と関係のない比較を外すか"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-47v0"]
	mark:      "undecided"
	issue:     381
}

nodes: "GROUP-0rab": {
	kind:  "Group"
	title: "例外"
	reqs:  ["REQ-4tqd", "REQ-5vp6", "REQ-5vw6"]
}

nodes: "REQ-4tqd": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "違反を通すには、DEC に規則・対象・対象のハッシュを書いた例外が要る。例外に当たる違反は表示されるが止めない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-5vp6": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "対象のハッシュが変わると例外は失効し、その違反はふたたび止まる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-5vw6": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "しきい値を緩める設定の変更と、検査を無効にするコメントは、whyline guard が拒否し、検査でも落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "GROUP-7gft": {
	kind:  "Group"
	title: "計測と定期レビュー"
	reqs:  ["REQ-7ydd", "SPEC-8xgw", "REQ-8z88", "REQ-92ng", "REQ-92z5", "REQ-9rsr"]
}

nodes: "REQ-7ydd": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "whyline review は、タグ review/last からの劣化（結合、複雑さ、例外の数）をモジュールごとに数え、劣化 × 変更回数の順に上位 3 件を返す"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-8xgw": {
	kind:      "Spec"
	goal:      "GOAL-1vh3"
	statement: "最初の親を辿ったマージが 20 件たまると、CI が review を実行し、上位 3 件の Issue が開く"
	verify:    "manual"
	category:  "function"
	serves:    ["REQ-7ydd"]
}

nodes: "REQ-8z88": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "レビューの Issue がすべて閉じると、タグ review/last が進む。DEC を付けて閉じた劣化は、次回から基準に含まれる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-92ng": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "計測値は差分ごとには止めない。例外の件数だけは、前回のレビュー時より増えると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-92z5": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "結合は既製のツールの出力だけから数え、強さ × 距離 × 変わりやすさで順位を付ける"
	verify:    "test"
	category:  "constraint"
}

nodes: "REQ-9rsr": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "重みの式と件数（20 件、上位 3 件）は設定 1 か所にあり、見直し条件を持つ DEC に結び付く"
	verify:    "test"
	category:  "constraint"
}

nodes: "GROUP-7nfm": {
	kind:  "Group"
	title: "契約と通知"
	reqs:  ["REQ-abcq", "REQ-awsp", "REQ-bjh4", "REQ-bnem", "REQ-bpjm"]
}

nodes: "REQ-abcq": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "製品が公開の入口に指定したファイルと外部 API の、互換性を壊す変更は、対応する DEC がなければ落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-awsp": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "拡張点でない判別共用体に種類が増えたら、止めずに PR の要約に出す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-bjh4": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "domain のファイルが半分以上書き換わったら、止めずに PR の要約に出す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-bnem": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "モジュールをまたいで一緒に変わるファイルの組を数え、レビューの入力に加える"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-bpjm": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "LLM のレビューは合否を決めない。指摘は rule-candidate ラベルの Issue になり、採否は人間が決める"
	verify:    "manual"
	category:  "constraint"
}

nodes: "GROUP-ct50": {
	kind:  "Group"
	title: "用語と表現"
	reqs:  ["REQ-drdf", "REQ-dzt8", "REQ-e3r2", "REQ-ezm9", "REQ-fad6"]
}

nodes: "REQ-drdf": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "用語（#Term）は定義ファイルにあり、却下した名前が文書や識別子に現れると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-dzt8": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "文書に書かれた ID とファイルのパスが実在しなければ落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-e3r2": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "whyline query show <ID> が、定義・上流と下流のつながり・検証を 1 画面で返す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-ezm9": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "必須の規則には、エージェント向けの案内と検査が対である。片方だけだと違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-fad6": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "規則ごとに、差分ごと・マージごと・定期のどれで回すかを設定でき、設定の変更は「差分を読む」の区分になる"
	verify:    "test"
	category:  "interface"
}

nodes: "GROUP-czge": {
	kind:  "Group"
	title: "学習と前提"
	reqs:  ["REQ-gkbh", "REQ-gvn8", "REQ-gzfh", "REQ-j8mc", "REQ-jczd", "REQ-jv5k"]
}

nodes: "REQ-gkbh": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "教訓（#Lesson）は、規則・テスト・スキルのどれかに結び付く。結び付かない教訓は違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-gvn8": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "既知の失敗は、テストコードの中の、Issue 番号と期限を持つ印で表す。期限を過ぎると落ちる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-gzfh": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "印のないテストの skip は落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-j8mc": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "GOAL は前提（#Assumption）に結び付けられる。refuted の前提に頼る active の GOAL は、扱いの DEC がなければ違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-jczd": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "inconsistency の Issue を閉じるには、足した規則・教訓・対処しない決定のどれかの ID が要る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-jv5k": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "上流スキルは、目的・外部と内部の制約・譲れない点を聞き、前提と機会（#Opportunity）として定義ファイルに書く"
	verify:    "manual"
	category:  "function"
}

nodes: "GROUP-k27r": {
	kind:  "Group"
	title: "基準と段階導入"
	reqs:  ["REQ-kdzf", "REQ-kjyt"]
}

nodes: "REQ-kdzf": {
	kind:      "Req"
	goal:      "GOAL-wcvg"
	statement: "whyline init --adopt が、今ある違反を 1 つの DEC に属する例外として書き出し、直後の検査が通る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-kjyt": {
	kind:      "Req"
	goal:      "GOAL-wcvg"
	statement: "decision-harness に導入し、新しい違反だけが止まり、直した分の例外が失効することを確かめる"
	verify:    "manual"
	category:  "function"
}

nodes: "GROUP-mcwb": {
	kind:  "Group"
	title: "厚い検証と整理"
	reqs:  ["REQ-ne7m", "REQ-nq55", "REQ-p048", "REQ-qk5y", "REQ-qqvf", "REQ-qw61", "REQ-qyk0", "REQ-rym2"]
}

nodes: "REQ-ne7m": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "REQ に検証の厚さ（例・性質・モデル）を宣言できる。「性質」に性質ベースのテストがない、「モデル」に TLA+ の仕様がないと違反になる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-nq55": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "TLA+ の仕様は TLC で検査し、失敗すると落ちる。モデルからのコード生成は、ここだけ認める"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-p048": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "指定したモジュールのミューテーションテストの結果を、定期レビューに証拠として出す。止めない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-qk5y": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "実装するエージェントが読めない場所に受け入れシナリオを置き、CI だけが実行する"
	verify:    "manual"
	category:  "constraint"
}

nodes: "REQ-qqvf": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "OWL の推論はクエリだけに使う。規則が推論の結果に依存すると落ちる"
	verify:    "test"
	category:  "constraint"
}

nodes: "REQ-qw61": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "概念（#Concept）と同期（#Sync）を宣言でき、概念どうしの直接の依存は落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-qyk0": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "着手できる Issue を依存（blocked by）の順にクエリでき、エージェント間の引き継ぎが Issue に残る。Issue と依存の読み出し先は差し替えられ、特定のサービスに固定しない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-rym2": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "レビュー 3 回のあいだ一度も赤くならなかった規則を、レビューに挙げる。外すには DEC が要る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-m6vq": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline は、検査していないものを、合格したように見せない"
	verify:    "test"
	category:  "quality"
}

nodes: "SPEC-9nqe": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths の行が、基点にも手元にも 1 つもないとき、whyline check は、それを違反にせず、分類がないことと、そのために調べていない検査の番号と名前を、SPEC-3a8s の範囲に続けて標準エラーに出す。調べていない検査は SPEC-2cmn と SPEC-zvpj で、kinds の行もなければ SPEC-8x8h を加える"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-5tdj": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths の行が、基点には 1 つ以上あり、手元に 1 つもないとき、whyline check は違反を 1 件出し、直し方で、基点の行を戻すよう案内する。行だけを消しても、ledger/paths.cue ごと消しても、分類していたファイルを一緒に消しても、同じ違反にする"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-m6vq"]
}

nodes: "SPEC-r6pj": {
	kind:      "Spec"
	goal:      "GOAL-9bj3"
	statement: "SPEC-8x8h の違反は、paths.cue の reads に書いた先頭にも同じ条件で出す"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-v6hr"]
}

nodes: "REQ-v6hr": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "PR を見る人は、変えた場所ごとに、差分、要点、意図とのずれのどれを読めばよいかが分かる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-at3w": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "whyline とは別のリポジトリにある小さな新規アプリ 1 つで、whyline を使って PR を 10 件マージし、whyline を 2 回更新する。その間に困ったことは、1 件ずつ、直すか見送るかまで決まっている"
	verify:    "manual"
	category:  "function"
}

nodes: "REQ-2qb6": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "PR をマージするかを決める人は、AI にその PR の解説を頼めば、コードを読まなくても、なぜ変えるかと、何がなくなり、何が変わり、何が増えるかが分かる。理由がどこにも書かれていなければ、推測で書かず、書かれていないと分かる。なくなるものには、アプリを使う人ができなくなることと、消した、飛ばした、隠したテストを 1 件ずつ入れ、代わりを足したものも省かない"
	verify:    "manual"
	category:  "function"
}

nodes: "REQ-cq9n": {
	kind:      "Req"
	goal:      "GOAL-d61y"
	statement: "要件か仕様を、どの決定も depends_on で指していなければ違反になる。仕様は、serves で指す要件に決定があっても、仕様そのものを指す決定が要る。superseded の決定は数えない"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-2r3z": {
	kind:      "Spec"
	goal:      "GOAL-d61y"
	statement: "REQ-cq9n の違反は、決定が指していない要件か仕様ごとに 1 件とし、rule に REQ-cq9n、id に要件か仕様の ID を入れ、fix で、足す理由を決定に書いて depends_on で指すよう案内する"
	verify:    "test"
	category:  "function"
	serves:    ["REQ-cq9n"]
}
