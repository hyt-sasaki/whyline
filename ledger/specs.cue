package ledger

nodes: "SPEC-ynxh": {
	kind:  "Spec"
	title: "定義ファイルと整合性検査"
	reqs:  ["REQ-gcs4", "REQ-mmw4", "REQ-zs6k", "REQ-nwaz", "REQ-f8py", "REQ-zdez", "REQ-fk92", "REQ-e3mf", "REQ-n2qg", "REQ-wfs3", "REQ-29tc", "REQ-3xr7", "REQ-w6k2", "REQ-t6kc", "REQ-eqx7", "REQ-v8wg"]
}

nodes: "REQ-t6kc": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "名前が VIEW- と ID で始まる観点のファイル（.apm/skills/design-viewpoints/viewpoints/VIEW-xxxx.<名前>.md）を、whyline check はファイル名から観点としてグラフに加え、中身は読まない。観点を指す参照の扱いは REQ-nwaz に従う"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-eqx7": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "status が top のアーキテクチャ特性どうしで rank が重なると、重なった特性がそれぞれ違反になる"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-v8wg": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "status が given_up のアーキテクチャ特性は、その特性を depends_on で直接指し、見直す条件（revisit_if）を持つ Decision がなければ違反になる。superseded の Decision は数えない"
	verify:    "rule"
	category:  "function"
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
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-zs6k": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "agreed の決定から depends_on だけを辿り、agreed 以外の決定（superseded の決定も含む）に届くと違反になる。supersedes は辿らない"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-nwaz": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "存在しない ID への参照は違反になる（定義ファイルの中と、テストや規則のファイル名からの参照）"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-f8py": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "確かめ方が「テスト」の REQ に受け入れテストがない、「規則」の REQ に規則ファイルがないと違反になる"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-zdez": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "cue を実行できない、cue vet が定義ファイルの誤りを示さずに失敗した、書き出しに失敗した、git の基準が取れない、知らないサブコマンドや不正な引数を渡した、ledger/ がない、規則が id・message・fix のいずれかを返さない、検査の処理がシグナルで止まり終了コードを返さない、のいずれかの場合は、評価できない（REQ-fk92 の 2）を返し、合格にしない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-fk92": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "違反は 1 件を JSON 1 行（rule・verdict・id・message・fix）で出し、verdict は violation とする。終了コードが 0 か 1 のときは、最後に、評価した規則の数（rules）と違反の件数（violations）だけを持つ JSON 1 行を出す。終了コードは 0（見つからず）・1（違反）・2（評価できない）のほかは返さない"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-e3mf": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline query impact <ID> は、指定した ID から影響を受ける REQ と、その受け入れテストを列挙する。影響を受ける REQ は起点の種類ごとに次のとおり。GOAL：その GOAL を goal に持つ REQ と、after でその GOAL の後に来る GOAL の REQ。SPEC：その SPEC の reqs に並ぶ REQ。REQ：その REQ 自身。DEC：deferred_by でその DEC を指す GOAL の REQ と、depends_on でその DEC を参照するものから辿った REQ"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-n2qg": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline query impact <ID> は、影響を受ける REQ を 1 行に 1 件の JSON {\"req\": REQ の ID, \"tests\": [受け入れテストのパス]} で、REQ の ID の順に出し、終了コード 0 で終わる。影響を受ける REQ がなければ何も出さずに 0 で終わる。受け入れテストのパスは acceptance/ の下で名前が REQ の ID と . で始まるものを、名前の順に並べる。指定した ID が定義ファイルにないときは評価できない（終了コード 2）"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-wfs3": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "規則ごとに合格と違反のフィクスチャが 1 つずつなければ落ちる。違反のフィクスチャで赤くならない規則も落ちる"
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

nodes: "REQ-3xr7": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "同じ条件で定義ファイルの REQ の件数を倍にしたとき、whyline check の時間は 2.5 倍を超えない。件数ごとの時間は 3 回の計測の中央値を使う"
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

nodes: "SPEC-qv2f": {
	kind:  "Spec"
	title: "変更のレビューの区分と `whyline guard`"
	reqs:  ["REQ-pjre", "REQ-6edn", "REQ-w3ny", "REQ-kkd8", "REQ-2cmn", "REQ-2vgv", "REQ-8nye", "REQ-avk3", "REQ-hq6t", "REQ-x7kd", "REQ-3aqd", "REQ-8x8h", "REQ-zvpj"]
}

nodes: "REQ-pjre": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、基点から HEAD までの差分のパスと大きさだけから、レビューの区分を 1 つ決める。区分は重い順に「全部読む」「要求とテストの差分だけ読む」「読まずにマージ」で、差分が当てはまるうちのいちばん重いものにする。check・hard に当たるパス、REQ-2cmn で検査側に加えるファイル、どの分類にも当たらないパスは「全部読む」、contract に当たるパスは「要求とテストの差分だけ読む」にする。impl の差分は、大きさが上限を超えるか行数が分からなければ「要求とテストの差分だけ読む」、そうでなければ「読まずにマージ」にする。大きさは行数とバイト数の両方で測り、削除は軽く数え、中身の変わらない移動は数えない。free のパスと、REQ-8nye で実装の PR に許す実装待ちの印の削除は数えない。同じ差分で paths.cue の分類を変えても、区分は軽くならない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-6edn": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、区分を route、理由の一覧を reasons に入れた JSON 1 行だけを出し、終了コード 0 で終わる。区分は「全部読む」を read-all、「要求とテストの差分だけ読む」を read-contract、「読まずにマージ」を auto-merge とする。理由は、その区分になったもとのパスか、差分の大きさを含む文にする。基点は whyline check と同じく --base で指定でき、見つからなければ評価できない（終了コード 2）"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-w3ny": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "PR のコミットごとに、レビューの区分とその理由を、必須のステータスと PR のラベルに出す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-kkd8": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "レビューの区分が「読まずにマージ」で、検査がすべて合格した PR だけを自動でマージする。自動マージは区分を出したコミットにだけ効き、そのあとに push したコミットには効かない"
	verify:    "manual"
	category:  "function"
}

nodes: "REQ-3aqd": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline route は、レビューの区分とともに変更の種類を返す。種類は「製品」「仕様」「開発」の 3 つで、差分のパスが paths.cue の product に当たれば製品、spec に当たれば仕様、どちらにも当たらなければ開発とする。2 種類以上に当たれば、当たった種類をすべて返す"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-8x8h": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths か kinds に書いた先頭のうち、最初のフォルダーは HEAD にあるのに HEAD のどのファイルにも当たらないものは、先頭ごとに違反になる。最初のフォルダーがまだない先頭と、ルートのファイルを指す先頭は、当たらなくても違反にしない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-zvpj": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "paths.cue の paths に 1 行でも書いてあるとき、HEAD のファイルのうち paths のどの先頭にも当たらないものは違反になる。違反は最初のフォルダーごとに 1 件、ルートのファイルはファイルごとに 1 件とし、その分類を先の PR で paths に足すように案内する"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-2cmn": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "検査側のパスと実装側のパスを同じ差分で触ると違反になる。検査側は paths.cue の check・hard・contract に当たるパスで、「全部読む」と「要求とテストの差分だけ読む」の両方のレビューの区分を含む。キット自身の開発にどこまで当てはめるかは保留。mise のタスク、package.json の scripts から呼ばれるファイルと、受け入れテストが import したり読んだりするファイルも検査側に数える。ただし、paths.cue で impl に当たるファイルは、そこから使われても実装側のまま数える。フックの設定から呼ばれるファイルは REQ-2vgv で数える。ワークフローの run: 行から呼ばれるファイルは保留"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-2vgv": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "フックの設定から呼ばれるファイルも、REQ-2cmn の検査側に数える。どのフックの設定を読むかは保留"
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

nodes: "REQ-avk3": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex の PreToolUse フックから呼ばれる whyline guard が、ブランチが検査側か実装側（REQ-2cmn）の片方だけに触っているとき、逆の側のファイルの編集を実行の前に拒否し、パスと理由を返す。1 回の編集で両方の側に触るときも拒否する。触った側は、手元にある PR の基点からの差分と、コミットしていない変更から数え、基点を取りに行かない。パスはリンクをたどった実体で、paths.cue の分類だけから判定する。free のパス、分類のないパス、リポジトリの外、REQ-8nye で実装の PR に許す印の削除は止めない。止めないときは何も出力しない。判定できないときは、編集を止めず、理由を標準エラーに出して終了コード 1 を返す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-hq6t": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex が、強制 push、git reset --hard、git clean、作業フォルダーの外の rm -rf を実行しようとすると、実行の前に理由を付けて拒否される"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-x7kd": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "Claude Code と Codex の PostToolUse フックが、ファイルの編集の直後に検査を走らせ、違反と直し方をエージェントに返す。止めるのではなく知らせるだけで、1 回 2 秒以内に終わる。フックが動かない環境のために、AGENTS.md にも同じ手順を書く"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-71xh": {
	kind:  "Spec"
	title: "ツールの契約と配布"
	reqs:  ["REQ-ndrt", "REQ-tbfe", "REQ-amv5"]
}

nodes: "REQ-ndrt": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "どのツールも meta でカテゴリーを 1 つ宣言し、実行時の権限はカテゴリーから決まる。ツールが別のツールを import すると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-tbfe": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "L1 の実行スクリプトのコードが合計 300 行を超える、または mise run check 全体がローカルで 60 秒を超えると落ちる。300 行は入口と各ツールの本体に当て、共有の kernel は別に数えて記録する。AGENTS.md が 60 行を超えても落ちる"
	verify:    "test"
	category:  "quality"
}

nodes: "REQ-amv5": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "別のリポジトリに版を固定して入れると whyline check が動く。スキルとフックは APM の lockfile と一致しなければ落ちる"
	verify:    "manual"
	category:  "function"
}

nodes: "SPEC-q5at": {
	kind:  "Spec"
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

nodes: "SPEC-m6nf": {
	kind:  "Spec"
	title: "雛形とスキル"
	reqs:  ["REQ-mvyg", "REQ-csb2", "REQ-pap6", "REQ-w9qt", "REQ-tv22", "REQ-bt3z"]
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

nodes: "REQ-pap6": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline init を再実行しても、人が書いたファイル（定義ファイルの中身、paths.cue、src）を上書きしない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-w9qt": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "lint・依存・型の規則は雛形にコピーせず、npm パッケージの設定を読み込む薄いファイルにする。キットの版を上げると規則が更新される"
	verify:    "test"
	category:  "constraint"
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

nodes: "SPEC-46e1": {
	kind:  "Spec"
	title: "製品コードの骨格"
	reqs:  ["REQ-4h3p", "REQ-a7jj", "REQ-cq0q", "REQ-dj2y", "REQ-1e1p"]
}

nodes: "REQ-4h3p": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline init area <名前> が src/<名前>/{domain,app,adapters} と公開の入口を置く"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-a7jj": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "依存が adapters → app → domain の向きに逆らう、または domain が I/O のモジュールを import すると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-cq0q": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "app と adapters の関数の複雑さが上限（2）を超えると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-dj2y": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "別のモジュールの内部（公開の入口以外）を import すると落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-1e1p": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "判別共用体の分岐漏れが落ちる"
	verify:    "test"
	category:  "function"
}

nodes: "SPEC-ew8p": {
	kind:  "Spec"
	title: "続きの計画"
	reqs:  ["REQ-v7k2", "REQ-gw3j", "REQ-d6aq", "REQ-qprx", "REQ-7hcx"]
}

nodes: "REQ-v7k2": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "後の段階は planned の GOAL として定義ファイルにあり、先行する GOAL と入口の条件を持つ。持たなければ形の違反になる"
	verify:    "test"
	category:  "interface"
}

nodes: "REQ-gw3j": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "whyline query roadmap が、完了条件を満たした active の GOAL、先行する GOAL の status がすべて done の planned の GOAL、見直し条件（revisit_if）を持つ決定を一覧する。完了条件を満たしたとは、GOAL の done_when に並ぶ REQ のどれにも実装待ちの印がなく、そのうち verify が manual の REQ がすべて同じ GOAL の confirmed にあることをいう。done_when のない GOAL は完了条件を満たさない。1 行に 1 件の JSON {\"kind\": \"done\" | \"ready\" | \"revisit\", \"id\": ID} を、done、ready、revisit の順、同じ kind の中は ID の順に出し、終了コード 0 で終わる"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-d6aq": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "active の GOAL が 1 つもなく、先行がすべて done の planned の GOAL が残っているとき、その GOAL に見送りの決定（DEC）がなければ違反になる。見送りの決定が superseded なら、見送りの記録がないものとして扱う"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-7hcx": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "status が done の GOAL が完了条件（REQ-gw3j）を満たさなければ、その GOAL の違反になる。dropped の GOAL と、完了条件を満たした active の GOAL は違反にしない"
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-qprx": {
	kind:      "Req"
	goal:      "GOAL-9bj3"
	statement: "セッション開始時のフック（Claude Code と Codex）と CI のジョブ要約が、roadmap の結果を毎回出す"
	verify:    "manual"
	category:  "interface"
}

nodes: "SPEC-0439": {
	kind:  "Spec"
	title: "宣言と抽出"
	reqs:  ["REQ-0tke", "REQ-1rkk", "REQ-26ed", "REQ-2htc", "REQ-2sa6", "REQ-3k90", "REQ-3qw6", "REQ-5y0y", "REQ-629a"]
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
	statement: "whyline check は domain を読み込み、Workflow・State・Transition・ExtensionPoint・Variant をグラフに加える。抽出結果はリポジトリに保存しない。読み込みはリポジトリの読み取りだけを許した権限で走り、通信、書き込み、子プロセスの起動はできない。Node.js の権限フラグは通信を止めないので、通信の禁止は CI では OS の隔離（コンテナやネットワーク名前空間）で保証し、手元では新しい Node.js で止まるかを先に確かめる。製品の domain は型を剥がすだけで読めるよう、erasableSyntaxOnly と拡張子つきの相対 import で書く"
	verify:    "test"
	category:  "function"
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
	statement: "遷移の関数は同期で純粋である。domain で async、時刻、乱数、I/O を使うと落ちる"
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

nodes: "SPEC-0d86": {
	kind:  "Spec"
	title: "構造の規則"
	reqs:  ["REQ-3rch", "REQ-43k0", "REQ-47v0", "REQ-4p1a"]
}

nodes: "REQ-3rch": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "初期状態から辿り着けない状態、終了状態へ辿り着けない状態は違反になる"
	verify:    "rule"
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
	statement: "あるモジュールの状態名や種類名を、別のモジュールが文字列で直書きすると落ちる。検査の対象は比較と case の値に現れる文字列に限り、代入やログは対象にしない。比較相手の型や判別キーまで見るかは GOAL-m483 で試す。lint の規則で見つけ、規則に渡す名前は抽出結果から組み立てる。ソースを文字列として検索しない"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-4p1a": {
	kind:      "Req"
	goal:      "GOAL-m483"
	statement: "3 層と構造の規則は domain を持つモジュールだけに当てる。domain を持たないモジュールには、理由の DEC がなければ違反になる"
	verify:    "rule"
	category:  "function"
}

nodes: "SPEC-0rab": {
	kind:  "Spec"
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

nodes: "SPEC-7gft": {
	kind:  "Spec"
	title: "計測と定期レビュー"
	reqs:  ["REQ-7ydd", "REQ-8xgw", "REQ-8z88", "REQ-92ng", "REQ-92z5", "REQ-9rsr"]
}

nodes: "REQ-7ydd": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "whyline review は、タグ review/last からの劣化（結合、複雑さ、例外の数）をモジュールごとに数え、劣化 × 変更回数の順に上位 3 件を返す"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-8xgw": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "最初の親を辿ったマージが 20 件たまると、CI が review を実行し、上位 3 件の Issue が開く"
	verify:    "manual"
	category:  "function"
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
	verify:    "rule"
	category:  "constraint"
}

nodes: "SPEC-7nfm": {
	kind:  "Spec"
	title: "契約と通知"
	reqs:  ["REQ-abcq", "REQ-awsp", "REQ-bjh4", "REQ-bnem", "REQ-bpjm"]
}

nodes: "REQ-abcq": {
	kind:      "Req"
	goal:      "GOAL-1vh3"
	statement: "モジュールの公開の入口と外部 API の、互換性を壊す変更は、対応する DEC がなければ落ちる"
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

nodes: "SPEC-ct50": {
	kind:  "Spec"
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
	verify:    "rule"
	category:  "function"
}

nodes: "REQ-fad6": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "規則ごとに、差分ごと・マージごと・定期のどれで回すかを設定でき、設定の変更は「全部読む」の区分になる"
	verify:    "test"
	category:  "interface"
}

nodes: "SPEC-czge": {
	kind:  "Spec"
	title: "学習と前提"
	reqs:  ["REQ-gkbh", "REQ-gvn8", "REQ-gzfh", "REQ-j8mc", "REQ-jczd", "REQ-jv5k"]
}

nodes: "REQ-gkbh": {
	kind:      "Req"
	goal:      "GOAL-ajzv"
	statement: "教訓（#Lesson）は、規則・テスト・スキルのどれかに結び付く。結び付かない教訓は違反になる"
	verify:    "rule"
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
	verify:    "rule"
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

nodes: "SPEC-k27r": {
	kind:  "Spec"
	title: "基準と段階導入"
	reqs:  ["REQ-kdzf", "REQ-kg17", "REQ-kjyt"]
}

nodes: "REQ-kdzf": {
	kind:      "Req"
	goal:      "GOAL-wcvg"
	statement: "whyline init --adopt が、今ある違反を 1 つの DEC に属する例外として書き出し、直後の検査が通る"
	verify:    "test"
	category:  "function"
}

nodes: "REQ-kg17": {
	kind:      "Req"
	goal:      "GOAL-wcvg"
	statement: "3 層の規則を、モジュールごとに有効にできる。有効にしたモジュールは戻せない（戻すには DEC が要る）"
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

nodes: "SPEC-mcwb": {
	kind:  "Spec"
	title: "厚い検証と整理"
	reqs:  ["REQ-ne7m", "REQ-nq55", "REQ-p048", "REQ-qk5y", "REQ-qqvf", "REQ-qw61", "REQ-qyk0", "REQ-rym2"]
}

nodes: "REQ-ne7m": {
	kind:      "Req"
	goal:      "GOAL-hnsk"
	statement: "REQ に検証の厚さ（例・性質・モデル）を宣言できる。「性質」に性質ベースのテストがない、「モデル」に TLA+ の仕様がないと違反になる"
	verify:    "rule"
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
