package ledger

import (
	"list"
	"regexp"
	"strings"
)

// ID は、一度付けたら変えない。使わなくなっても、別のものに使い回さない。古い Issue やコミットに書かれた ID から、同じものをたどれるようにするため。
#ID:       =~"^(\(#IDPrefix))-\(#IDBody)$"
#IDPrefix: "GOAL|GROUP|REQ|SPEC|DEC|VIEW|CHAR"

// 接頭辞のあとの 4 文字。src/kernel/id.ts と同じにする。
#IDBody: "[0-9a-hjkmnp-tv-z]{4}"

#GoalID:  #ID & =~"^GOAL-"
#GroupID: #ID & =~"^GROUP-"
#ReqID:   #ID & =~"^REQ-"
#SpecID:  #ID & =~"^SPEC-"
#DecID:   #ID & =~"^DEC-"

// 観点（レビューで何をどう見るかの文章）。定義ファイルには書かず、観点のファイル名から抽出する
#ViewID: #ID & =~"^VIEW-"
#CharID: #ID & =~"^CHAR-"

#Goal: {
	kind:  "Goal"
	id:    #GoalID
	title: string
	// 誰が、何に困り、何を得たいか（REQ-7rj7）。要件の文にない場面をどちらに決めるかは、ここから選ぶ
	need?:        string
	// 要件の文から読み取れない使われ方と、この GOAL で増えるもの・増やさないもの（REQ-t5kd、SPEC-m3vy）。
	// direction は、同じ要件を満たす 2 つの作り方から選ぶときだけに使う。機能を足す理由にはしない（DEC-b5hx）
	usage?:       [#Premise, ...#Premise] & list.MaxItems(4)
	direction?:   [#Premise, ...#Premise] & list.MaxItems(3)
	status!:      "planned" | "active" | "done" | "dropped"
	metric:       string
	budget:       string
	due?:         string
	after:        [...#GoalID] | *[]
	entry?:       string
	deferred_by?: #DecID
	// 完了条件（SPEC-gw3j、SPEC-m8kt、SPEC-r5ye）：done_when に並ぶ REQ と、それにつながる SPEC がすべて通れば完了条件を満たしたとする。
	// verify が manual のものは、人が確かめて confirmed に書いたものだけを通ったとする。期日は due に書く
	done_when?: [#ReqID, ...#ReqID]
	confirmed?: [...(#ReqID | #SpecID)]
	if status == "planned" {after: [_, ...], entry: string}
}
// 開発の前提の 1 件。source は出どころ（ID、Issue の番号、ファイル）。confirmed は、人が確認したものだけに書く
#Premise: {text: string, source: string, confirmed?: true}
#Group: {kind: "Group", id: #GroupID, title: string, reqs: [...(#ReqID | #SpecID)]}
#Req: {
	kind:      "Req"
	id:        #ReqID
	goal:      #GoalID
	statement: string
	verify:    "test" | "manual" | error("verify は test か manual にしてください。")
	// function：入力や操作に対する振る舞い。whyline が違反を検出する振る舞いも含む。
	// interface：終了コード、出力やファイルの形など、使う側との取り決め。
	// quality：検査時間や出力の安定性など、振る舞いの良さ。
	// constraint：whyline 自身の作り方や使う道具にかかる縛り。
	category?: "function" | "interface" | "quality" | "constraint"
}

// 仕様（REQ-s4mk）：要件（REQ）の文だけでは決まらない場面で、どうなるか。goal・statement・verify・category は REQ と同じ。
#Spec: {
	kind:      "Spec"
	id:        #SpecID
	goal:      #GoalID
	statement: string
	verify:    "test" | "manual" | error("verify は test か manual にしてください。")
	category?: "function" | "interface" | "quality" | "constraint"
	// どの要件のためのものか。要件がまだ書かれていなければ省き、GROUP の reqs に並べる。
	serves?: [#ReqID, ...#ReqID]
	// undecided：まだ決めていない。決める Issue の番号を issue に書く。may：どちらでもよい。ないときは、書いたとおりに守る。
	mark?:  "undecided" | "may"
	issue?: int & >0
	if mark != _|_ if mark == "undecided" {issue!: int}
}

#Decision: {
	kind:          "Decision"
	id:            #DecID
	title:         string
	status:        "agreed" | "provisional" | "superseded"
	reversibility: "easy" | "costly" | "irreversible"
	why:           string & strings.MaxRunes(300)
	revisit_if?:   string
	depends_on:    [...#ID] | *[]
	supersedes:    [...#DecID] | *[]
}

// アーキテクチャ特性。top は作りで優先し、guarded は REQ と観点で守り、given_up は優先しない。
// 特性どうしがぶつかったら、top の rank の小さい方を取る。順位はここにだけ書く。
#Characteristic: {
	kind:       "Characteristic"
	id:         #CharID
	name:       string
	scenario:   string
	importance: "high" | "medium" | "low"
	difficulty: "high" | "medium" | "low"
	status!:    "top" | "guarded" | "given_up"
	concerns:   [#GoalID, ...#GoalID]
	checked_by: [...(#ReqID | #SpecID | #ViewID)] | *[]
	if status == "top" {rank: 1 | 2 | 3}
	if status != "given_up" {checked_by: [_, ...]}
}

// 種類は ID の接頭辞で決まる。#Goal | #Req … の「どれか」で書くと、誤りが 1 つでもあるときに、CUE は当てはまらない種類の分も並べ、原因を言わない。
nodes: {
	[=~"^GOAL-"]~(ID,_):                    #Goal & {id: ID}
	[=~"^GROUP-"]~(ID,_):                   #Group & {id: ID}
	[=~"^REQ-"]~(ID,_):                     #Req & {id: ID}
	[=~"^SPEC-"]~(ID,_):                    #Spec & {id: ID}
	[=~"^DEC-"]~(ID,_):                     #Decision & {id: ID}
	[=~"^CHAR-"]~(ID,_):                    #Characteristic & {id: ID}
	[!~"^(GOAL|GROUP|REQ|SPEC|DEC|CHAR)-"]: error("ID の先頭は GOAL-、GROUP-、REQ-、SPEC-、DEC-、CHAR- のどれかにしてください。")
}

// 実装待ちの印。REQ か SPEC ごとに ledger/pending/ に 1 ファイル置き、実装の PR が消す（REQ-8nye）。
#Pending: [#ReqID | #SpecID]: true
pending: #Pending

// パスの分類（SPEC-pjre、SPEC-2cmn）。ledger/paths.cue に「パスの先頭: 分類」で書く。先頭が "/" で終われば
// そのディレクトリの下、そうでなければそのファイルに当たる。2 つ以上の先頭に当たるときは長く当たった方を使う。
// 同じ先頭には分類を 1 つしか書けない（2 つ書くと定義ファイルの検査で失敗する）。
// check・hard・contract に当たるパスが検査側、impl が実装側、free は数えない。
#PathClass: "check" | "hard" | "contract" | "impl" | "free"
paths: [string]:       #PathClass
paths: [=~#BadPrefix]: error(#PrefixHint)

// 読み方（SPEC-pjre）。paths と同じ書き方と当て方で、担当を分ける paths とは別に書く。diff は差分を読む、
// summary は要点を読む、drift はずれだけ見る。どの先頭にも当たらないパスは diff になる。
#ReadMode: "diff" | "summary" | "drift"
reads: [string]:       #ReadMode
reads: [=~#BadPrefix]: error(#PrefixHint)

// 変更の種類の分け方（SPEC-3aqd）。paths と同じ書き方と当て方で、レビューの区分とは別に書く。
// どちらにも当たらないパスは「開発」になるので、書くのは product（配る物）と spec（仕様）だけ。
#ChangeKind: "product" | "spec"
kinds: [string]:       #ChangeKind
kinds: [=~#BadPrefix]: error(#PrefixHint)

// git が出すパスには決して当たらない書き方
#BadPrefix:  #"^$|^/|//|(^|/)\.{1,2}(/|$)|[*\\]"#
#PrefixHint: "パスの先頭は、リポジトリのルートからの書き方にしてください（例：src/、mise.toml）。先頭の / と ./、..、*、\\ は使えません。"

// 差分で変わったパスと、その側（SPEC-2cmn）。whyline check が git の差分と paths.cue から入れ、
// 定義ファイルには書かない。分類に当たらないパスは入れない。
#Side: "check" | "impl"
changed: [string]: #Side

#Mention: "(REQ|SPEC)-\(#IDBody)"

jsonld: {
	"@context": {
		"@vocab":    "urn:harness:"
		kind:        "@type"
		goal:        {"@type": "@vocab"}
		spec:        {"@type": "@vocab"}
		reqs:        {"@type": "@vocab"}
		pending:     {"@type": "@vocab"}
		depends_on:  {"@type": "@vocab"}
		supersedes:  {"@type": "@vocab"}
		after:       {"@type": "@vocab"}
		deferred_by: {"@type": "@vocab"}
		done_when:   {"@type": "@vocab"}
		confirmed:   {"@type": "@vocab"}
		concerns:    {"@type": "@vocab"}
		checked_by:  {"@type": "@vocab"}
		serves:      {"@type": "@vocab"}
		refers:      {"@type": "@vocab"}
	}
	"@graph": [
		for k, n in nodes {
			{for f, v in n {(f): v}}
			"@id": "urn:harness:\(k)"
			// 仕様が頼る REQ と SPEC。手では書かず、文にある番号から作る
			if n.kind == "Spec" if n.statement =~ #Mention {refers: regexp.FindAll(#Mention, n.statement, -1)}
		},
		for r, _ in pending {"@id": "urn:harness:pending/\(r)", kind: "Pending", pending: r},
		for p, side in changed {kind: "Change", path: p, "side": side},
	]
}
