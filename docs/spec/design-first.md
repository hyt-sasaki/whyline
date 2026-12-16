# 設計（最初の段階）

最初の段階のキットは、定義ファイル（CUE）とコードから毎回 1 つのグラフを作り、SPARQL の規則を流して 3 値の結果を返す小さな CLI と、それを新しいプロジェクトに据え付ける雛形・スキル・フックの組です。ツールは 5 つ（check・guard・route・query・init）で、規則・クエリ・lint の設定はデータとして足します。GOAL-m483 以降の部品は[設計（2 段階目以降）](design-later.md)にあります。

## 全体の流れ

入力は定義ファイルとコードの 2 つで、どちらも同じグラフに入ります。マージを止められるのは上の段（L1）だけです。レビューの区分の導出とクエリ（L2）は、検査を通ったグラフだけを読みます。

## リポジトリの構成

人間が所有する正本（L0）は `ledger/`・`paths.cue`・`rules/`・`queries/` の 4 か所です。コードは `src/` にあり、L1 の実行スクリプトは `src/kernel/` とツール 2 つだけです。

```
whyline/
  ledger/                 L0 定義ファイル（package ledger）
    schema.cue            型と JSON-LD の書き出し（製品にも配る）
    goals.cue  specs.cue  reqs.cue  decisions.cue  tasks.cue
  paths.cue               L0 パスの分類
  rules/                  L0 検査の規則（1 規則 1 ファイル、製品にも配る）
    REQ-2q76.orphan-task.rq
  queries/                L0 クエリ（impact.rq、pending.rq、roadmap.rq）
  config/                 L0 製品に配る設定（eslint、dependency-cruiser、tsconfig、mise、CI）
  templates/              init が置く雛形（人が書き足す場所と、config を読み込む薄いファイル）
  fixtures/               規則ごとの合格と違反、3 層の検査用の小さなプロジェクト
    REQ-2q76/pass.cue  fail.cue
    project/
  acceptance/             受け入れテスト
    REQ-gcs4.shape.test.ts
  src/
    main.ts               入口。動詞からツールを選び、カテゴリーから権限を付ける
    kernel/               L1 共通部（グラフを作る、3 値で出力する）
    tools/
      check.ts  guard.ts  L1
      route.ts  query.ts  init.ts  L2
  apm/                    APM パッケージ
    skills/               whyline-start、whyline-upstream、whyline-change、whyline-inconsistency
    hooks/                PreToolUse の `whyline guard`、セッション開始時の roadmap
    instructions/         エージェント向けの指示
  mise.toml  package.json  eslint.config.js  .dependency-cruiser.cjs
  .github/workflows/check.yml
  .github/ISSUE_TEMPLATE/inconsistency.yml
```

規則と受け入れテストは、ファイル名の先頭に REQ の ID を持ちます。抽出はファイル名だけを読み、ファイルの中身は解析しません。

## ツールの一覧と権限

最初の段階のツールは 5 つです。計測は専用のツールを作らず、gh と mise で済ませます。

| 呼び方 | カテゴリー | 層 | 入力 | 出力 |
| --- | --- | --- | --- | --- |
| `whyline check` | 検査 | L1 | 定義ファイル、ファイル名、git の差分 | 違反 1 件 1 行と終了コード |
| `whyline guard` | guard | L1 | フックの JSON（標準入力） | 許可、または拒否と理由 |
| `whyline route` | 導出 | L2 | 検査を通ったグラフ | レビューの区分と理由の JSON 1 行 |
| `whyline query <名前> [ID]` | クエリ | L2 | 検査を通ったグラフ、`queries/<名前>.rq` | 結果の行 |
| `whyline init [area <名前>]` | 生成 | L2 | `templates/` | リポジトリ内のファイル（あるものは触らない） |
| `mise run check` | 接着 | L3 | — | whyline check、tsc、ESLint、dependency-cruiser、実装待ちを理解する受け入れテストの実行、apm audit を順に呼ぶ。CI もローカルもこの 1 つを呼び、node --test を直接は呼ばない |
| `mise run metrics` | 接着 | L3 | gh の出力 | 週次の 3 指標 |

- **各ツールは `meta` を 1 つ export します。** `export const meta = { name: "check", category: "check" } as const satisfies ToolMeta` の形で、型検査がカテゴリーの書き間違いを弾きます。
- **権限は入口が付けます。** `main.ts` は権限なしで起動し、動詞からツールの `meta` を読み、カテゴリーに対応する Node.js の権限フラグを付けて本体を起動し直します。対応表は kernel の 1 か所にだけ置きます。
- **読むだけの 4 つは同じ権限です。** リポジトリの読み取りと、cue・git の実行だけを許します（`--permission --allow-fs-read=<リポジトリ> --allow-child-process`）。生成の `init` だけ、リポジトリの中への書き込みが加わります。通信が要るツールは最初の段階にありません。
- **子プロセスの許可は抜け道になりえます。** Node.js の権限は子プロセスに及ばないので、これは誤操作を防ぐ仕切りであり、悪意あるコードは防げません。
- **L2 のツールは kernel の `loadGraph()` だけからグラフを受け取ります。** `loadGraph()` は cue vet が落ちていれば「評価できない」を返すので、検査を通っていない定義ファイルから導出することはありません。`init` はグラフを読みません。

## 定義ファイルのスキーマとグラフの語彙

型は閉じた定義で、余計な項目は `cue vet` が弾きます。JSON-LD は同じファイルから書き出し、変換コードは持ちません。下の形は実測で動作を確かめています。

```cue
package ledger

import "strings"

#ID:     =~"^(GOAL|SPEC|REQ|TASK|DEC)-[0-9a-hjkmnp-tv-z]{4}$"
#GoalID: #ID & =~"^GOAL-"
#SpecID: #ID & =~"^SPEC-"
#ReqID:  #ID & =~"^REQ-"
#DecID:  #ID & =~"^DEC-"

#Goal: {
	kind:         "Goal"
	id:           #GoalID
	title:        string
	status:       "planned" | "active" | "done" | "dropped"
	metric:       string
	budget:       string
	due?:         string
	after:        [...#GoalID] | *[]   // 先行する GOAL
	entry?:       string               // 入口の条件
	deferred_by?: #DecID               // 見送りの決定（DEC）
	if status == "planned" {after: [_, ...], entry: string}
}
#Spec: {kind: "Spec", id: #SpecID, title: string, reqs: [...#ReqID]}
#Req: {kind: "Req", id: #ReqID, goal: #GoalID, statement: string, verify: "test" | "rule" | "manual"}
#Task: {kind: "Task", id: #ID & =~"^TASK-", spec: #SpecID, issue?: int, pending: [...#ReqID] | *[]}
#Decision: {
	kind:          "Decision"
	id:            #DecID
	title:         string
	status:        "agreed" | "provisional" | "superseded"
	reversibility: "easy" | "costly" | "irreversible"
	why:           string & strings.MaxRunes(300)
	revisit_if?:   string
	depends_on:    [...#ID] | *[]
}
#Node: #Goal | #Spec | #Req | #Task | #Decision

nodes: [string]~(ID,_): #Node & {id: ID}

jsonld: {
	"@context": {
		"@vocab": "urn:harness:"
		kind:     "@type"
		goal: {"@type": "@vocab"}, spec: {"@type": "@vocab"}, reqs: {"@type": "@vocab"}
		pending: {"@type": "@vocab"}, depends_on: {"@type": "@vocab"}
		after: {"@type": "@vocab"}, deferred_by: {"@type": "@vocab"}
	}
	"@graph": [for k, n in nodes {{for f, v in n {(f): v}}, "@id": "urn:harness:\(k)"}]
}
```

**2026-12-06 の修正（外部レビューの指摘を確認して反映）。** 次の 3 点を直しました。修正後の形は 2026-12-06 に実測し、CUE 0.18.0 でそのまま通ること、\`after\` と \`deferred\_by\` が IRI になること、種類違いの参照を \`cue vet\` が拒否することを確かめました。

- `@context` に `after` と `deferred_by` がなく、この 2 つが IRI ではなくただの文字列として出力される状態でした。そのままでは `handoff`（REQ-d6aq）と `dangling`（REQ-nwaz）がこの 2 つの辺を辿れません。グラフの辺にも `after` と `deferred_by` が加わります。
- 参照先の種類を型で縛りました（`#GoalID` など）。以前は `deferred_by: "REQ-1234"` のような種類違いの参照が `cue vet` を通っていました。`depends_on` だけは、決定がどの種類にも依存できるよう `#ID` のままです。
- `#Task` から `title` を外し、`issue`（Issue の番号）にしました。「Task には Issue の番号だけを書く」というバックログの方針に合わせています。

あわせて、Task は 1 件 1 ファイル（`ledger/tasks/TASK-xxxx.cue`）に置く形に改めます。`ledger/tasks.cue` の 1 ファイルにまとめると、実装待ちの追加と解除のたびに全 PR が同じファイルで衝突するためです。CUE は同じパッケージのファイルを自動で合成します。ただし実測したところ、\`cue vet ./ledger\` は下のディレクトリを読まないため、検査の入口では ledger/ と ledger/tasks/ のファイルを並べて cue に渡しています（2026-12-06 実測で訂正）。

ツールのカテゴリーは全部で 7 つです（guard、check、derive、generate、query、effect、glue）。最初の段階のツール 5 つが使うのはこのうち 5 つで、effect と glue に当たるツールは最初の段階にはありません。

グラフのノードと辺は次のとおりです。定義ファイルから来るものと、コードから抽出するものが同じグラフに入ります。

| ノード | 出どころ | 辺 |
| --- | --- | --- |
| Goal・Spec・Req・Task・Decision | `cue export ./ledger -e jsonld` | Spec `reqs` Req、Req `goal` Goal、Task `spec` Spec、Task `pending` Req、Decision `depends_on` Decision |
| Test | `acceptance/` のファイル名 | Test `verifies` Req |
| Rule | `rules/` のファイル名 | Rule `verifies` Req |
| Change | `git diff --name-only <基準>` と paths.cue | Change `touches` パス。パスごとに側（検査・実装）と行数を持つ |

- **`id` は短い ID の文字列として残します。** 規則は `?id` を返すだけで、出力用に IRI を切り詰める処理が要りません。
- **型は 3 つの追加項目をまだ持ちません。** 人間の発言の欄、名前の候補と却下、前提（#Assumption）は v1 で必要になったら DEC を付けて足します。

## 検査の段取りと規則

`whyline check` は 5 段で動きます。グラフは毎回メモリ上に作り直し、ファイルにもキャッシュにも残しません。

1. **形を見る。** `cue vet ./ledger` を実行します。失敗したら cue のメッセージをそのまま違反として出します。cue を実行できなければ「評価できない」です。
2. **グラフを作る。** `cue export -e jsonld` の出力と、ファイル名・差分から作ったノードを、oxigraph のストアに読み込みます。
3. **規則を流す。** `rules/*.rq` を名前順に実行します。各規則は `?id`・`?message`・`?fix` の行を返し、0 行なら「見つからず」です。
4. **実装待ちを分ける。** 開いている Task の `pending` に載っている REQ の規則は、違反に `pending` の印を付けて終了コードに数えません。
5. **出力する。** 違反 1 件を JSON 1 行で標準出力に出し、最後に要約 1 行（規則数、違反数、所要ミリ秒）を出します。

規則は SPARQL の 1 ファイルで、直し方も問い合わせの中に書きます。事前の導き（直し方）と事後の検査が同じファイルに並びます。

```sparql
# rules/REQ-2q76.orphan-task.rq
PREFIX : <urn:harness:>
SELECT ?id ?message ?fix WHERE {
  ?t a :Task ; :id ?id .
  FILTER NOT EXISTS { ?t :spec/:reqs/:goal ?g . ?g a :Goal }
  BIND("Task が Goal に届かない" AS ?message)
  BIND("REQ を持つ Spec を spec に指定するか、Task を消す" AS ?fix)
}
```

2026-12-06 の修正：経路を `(:spec|:reqs|:goal)+` から `:spec/:reqs/:goal` に改めました。以前の形は辺の順序を問わないため、Spec を経ない経路でも通ってしまいます。「Spec と REQ を経て Goal に届く」という REQ-2q76 の文言どおりにしました。

```json
{"rule":"REQ-2q76.orphan-task","verdict":"violation","id":"TASK-e5f6","message":"Task が Goal に届かない","fix":"REQ を持つ Spec を spec に指定するか、Task を消す"}
```

| 規則 | REQ | 違反になるもの | 問い合わせの要点 |
| --- | --- | --- | --- |
| orphan-task | REQ-2q76 | Goal に届かない Task | `(:spec\|:reqs\|:goal)+` の先に Goal がない |
| cycle | REQ-mmw4 | 循環する決定 | `?d :depends_on+ ?d` |
| unsettled-dep | REQ-zs6k | agreed 以外に依存する agreed の決定 | `:depends_on+` の先の `:status` |
| dangling | REQ-nwaz | 存在しない ID への参照 | IRI を指す辺の先に型がない |
| unverified | REQ-f8py | active か done の GOAL に属する、テストも規則もない REQ | `verify` に応じた `:verifies` がない |
| mixed-change | REQ-2cmn | 検査側と実装側の両方に触れる差分 | Change の `touches` に両方の側がある |
| handoff | REQ-d6aq | active の GOAL がないのに、見送りの決定もなく残っている着手可能な planned の GOAL | `:after` の先がすべて done で `:deferred_by` がない |

クエリは 3 本です。`impact` は起点の種類ごとに決めた辺（下の表）を辿って REQ と Test を返し、`pending` は実装待ちの REQ を返します。`mise run check` は `pending` の結果を使い、実装待ちの REQ の受け入れテストも型検査と実行を行って、失敗していることを確認します（REQ-8nye）。`roadmap` は、出口に届いた active の GOAL、着手できる planned の GOAL、見直し条件を持つ決定を返します。

GOAL の出口条件と DEC の見直し条件は、自然文のほかに、通るべき REQ の一覧と日付を持つ欄に書きます。`roadmap` はこの欄を使って、出口に届いた GOAL と見直しの時期に来た決定を判定します（2026-12-12）。期限を過ぎたものは知らせるだけで、検査は落としません（2026-12-13）。

同梱の規則は製品でも実行しますが、その合格は製品の REQ の検証として数えません。製品の REQ を検証するのは、製品の rules/ と受け入れテストだけです（2026-12-12）。

`impact` が辿る辺は、起点の種類ごとに次のとおりです（2026-12-12）。見つけた REQ ごとに、その受け入れテストも返します。

| 起点 | 影響を受ける REQ |
| --- | --- |
| GOAL | その GOAL を goal に持つ REQ。after でその GOAL の後に来る GOAL の REQ も含める |
| SPEC | その SPEC の reqs に並ぶ REQ |
| REQ | その REQ 自身 |
| TASK | Task の pending にある REQ と、Task の spec の reqs に並ぶ REQ |
| DEC | deferred\_by でその DEC を指す GOAL の REQ と、depends\_on でその DEC を参照するものから辿った REQ |

- **テストはフィクスチャだけです。** `fixtures/<REQ>/pass.cue` と `fail.cue` を置き、node:test の 1 本が全規則を流して、pass は 0 行、fail は 1 行以上を確かめます。規則を足してもテストのコードは増えません。
- **新しい規則には実例が要ります。** 規則の PR は「全部読む」の区分なので、不整合の実例（inconsistency の Issue 番号）が本文にあるかを人間が確かめます。最初の 7 本は実例がまだないので、採用の決定（DEC）を根拠にします。

## レビューの区分の導出と `whyline guard`

パスの分類は `paths.cue` の 1 か所に書きます。検査も、レビューの区分の導出も、`whyline guard` も、これを `cue export` した JSON を読みます。

```cue
package paths

// 全部読む：検査そのもの
check: ["rules/**", "fixtures/**", "src/main.ts", "src/kernel/**", "src/tools/check.ts", "src/tools/guard.ts",
	"ledger/schema.cue", "paths.cue", ".github/**", "apm/**", "mise.toml", "package.json", "package-lock.json",
	"eslint.config.js", ".dependency-cruiser.cjs", "config/**", "templates/**"]
// 全部読む：戻しにくい所。空で始め、DEC とともに足す
hard: []
// 要求とテストの差分だけ読む
contract: ["ledger/**", "acceptance/**", "queries/**"]
// どちらの PR からも触れる
free: ["ledger/tasks.cue"]
auto_max_lines: 400
```

- **レビューの区分は重いほうを採ります。** `check` か `hard` に 1 つでも当たれば「全部読む」、`contract` に当たるか実装の差分が 400 行を超えれば「要求とテストの差分だけ読む」、それ以外は「読まずにマージ」です。
- **パターンの照合は Node.js 標準の `path.matchesGlob` を使います。** 自前の照合は書きません。
- **`whyline guard` は 2 段です。** 決まった破壊的コマンド（`git push --force`、`git reset --hard`、`git clean`、作業フォルダー外の `rm -rf`）は Claude Code の permissions の deny に書きます。`whyline guard` が見るのは deny で書けない 1 点だけで、Edit と Write の対象が、いまのブランチがすでに触っている側と逆の側なら拒否します。
- **`whyline guard` が守るのは Claude Code の中だけです。** ほかの手段での編集は、CI の mixed-change 規則が止めます。
- **`whyline guard` の速さ。** 上限は 100 ms です。試作では mise と Node.js の起動を含めて中央値 123 ms でした（2026-12-06）。`whyline guard` だけは mise を通さず、フックから Node.js を権限フラグ付きで直接起動します。上限を見直すかは、直接起動で測り直してから決めます（2026-12-12）。
- **`whyline guard` は事故を止める役です。** Bash の入力を正規表現で調べるので、抜け道をすべては塞げません。試作では git -C を付けた強制 push と、+ を付けた push が最初は抜けました。強制 push を止める最後の守りは GitHub のルールセットに置きます（2026-12-12）。
- **分類にないパスは「全部読む」にします。** 実装の側も paths.cue に `implementation` として書き、どれにも当たらないパス（ルートの CLAUDE.md など）は重いほうの区分に回します（2026-12-13）。
- **paths.cue のパターンそのものも検査します。** 何にも当たらないパターンや書き方の誤りは `whyline check` が違反にし、照合の前にパスの書き方をそろえます（2026-12-13）。
- **検査が呼ぶファイルも検査側です。** フックの設定、mise のタスク、package.json の scripts から呼ばれるファイルと、受け入れテストが import したり読んだりするファイルを、`whyline check` がたどって検査側に加えます。ワークフローの run: 行から呼ばれるファイルは保留です（2026-12-13）。
- **大きさは行数とバイト数の両方で見ます。** 削除と移動は軽く数え、free のパスは数えません。モジュールごとに 1 日の合計を知らせる仕組みは保留です（2026-12-13）。
- **`whyline guard` が比べる元は PR の基点です。** 基点は作業の始めに 1 回だけ取得し、呼ばれるたびには取りに行きません。パスはリンクをたどった実体で判定し、対象から外すパスの一覧を持ちます（2026-12-13）。
- **生成されたファイルは、生成元と同じ分類として扱います**（2026-12-13）。
- **実装の PR が Task に対してできるのは、削除と pending を減らす変更だけです。** それ以外の変更は mixed-change の規則が止めます（2026-12-13）。

## 雛形と init

`whyline init` が置くのは、人が書き足す場所と、キットの設定を読み込む薄いファイルだけです。規則の本体は npm パッケージに残すので、キットの版を上げれば製品側の規則も更新されます。

| 置くもの | 中身 |
| --- | --- |
| `ledger/{goals,specs,reqs,decisions,tasks}.cue` | package 宣言だけの骨組み。型はキットの `schema.cue` を使う |
| `paths.cue` | 既定の分類（検査側・契約・自由） |
| `mise.toml` | キットのレシピを `import` する 1 行と、製品固有のレシピを書く場所 |
| `eslint.config.js`・`.dependency-cruiser.cjs`・`tsconfig.json` | キットの `config/` を読み込む 1〜3 行 |
| `.github/workflows/check.yml` | キットの再利用可能ワークフローを、コミットを固定して呼ぶ |
| `.github/ISSUE_TEMPLATE/inconsistency.yml` | 必須項目つきのテンプレート |
| `apm.yml` | キットの APM パッケージへの依存 |
| `src/<名前>/{domain,app,adapters}/` と `src/<名前>/index.ts` | `whyline init area <名前>` のときだけ |

- **すでにあるファイルには触りません。** 再実行は足りないものを足すだけで、上書きのオプションは持ちません（REQ-pap6）。
- **雛形の版は持ちません。** 製品の package.json にあるキットの版が、そのまま規則と設定の版です。
- **テストは一時フォルダーで行います。** 空のフォルダーに init を実行し、そのまま `mise run check` が通ることを確かめます（REQ-mvyg）。
- **公開リポジトリで使うときの安全策を、手引きとして 1 枚置きます**（2026-12-13）。外部のフォークから来た PR は自動マージにしない。check.yml は pull\_request で動かし、pull\_request\_target や要らない書き込みの権限を使わない。外部の人が書いた Issue やコメントを、エージェントへの指示として扱わない。定義ファイルや DEC に秘密や社内の情報を書かない。この 4 点を載せます。

## スキルとフック

スキルは手順だけを書き、規則の内容は写しません。違反の意味と直し方は、`whyline check` の出力（message と fix）から読ませます。

| スキル | 使う場面 | 進め方 |
| --- | --- | --- |
| whyline-start | 新しいプロジェクトの最初 | 目的・制約・譲れない点を聞く。npm と APM でキットを入れ、`whyline init` を実行する。最初の GOAL・SPEC・REQ・Task を定義ファイルに入れ、`mise run check` を通す |
| whyline-upstream | 作りたいものが出たとき | GOAL・SPEC・REQ・DEC に落とす。REQ は観測できる形で書き、DEC には戻しやすさと見直し条件を書く。検査の PR として出す |
| whyline-change | Task を進めるとき | roadmap と Task を確かめる。検査の PR（REQ、テストか規則、pending）を先に出し、次に実装の PR を出して Task を消す。落ちたら 3 手（コードを直す、意図を直す、DEC 付きの例外）から選ぶ |
| whyline-inconsistency | マージ後に不整合を見つけたとき | テンプレートで Issue を開き、捕まえるべきだった検査と関わる ID を書く。規則にできるなら検査の PR を出す |

| フックと設定 | 働き |
| --- | --- |
| PreToolUse | `whyline guard` を呼び、実装中のブランチでの検査側ファイルの編集を拒否する |
| SessionStart | `whyline query roadmap` の結果をエージェントの文脈に入れる |
| permissions の deny | 決まった破壊的コマンドを拒否する |
| エージェント向けの指示 | 検査を弱めない、レビューの区分に従う、文章を写さず ID で参照する、の 3 点 |

- **スキルとコマンドの食い違いは検査します。** スキルの本文に出てくる `whyline <動詞>` と `mise run <タスク>` を、CLI の動詞一覧と `mise tasks` に突き合わせるテストを 1 本置きます（REQ-tv22）。
- **APM が Claude Code のフックと permissions を配れるかは未確認です。** 配れなければ、`whyline init` が `.claude/settings.json` を置きます。実装の段 9 で確かめます。

## 製品コードの骨格の検査

3 層は、キットの `config/` に置いた既製のツールの設定で守ります。自前の解析は書きません。

| 設定 | 規則 |
| --- | --- |
| dependency-cruiser | app は adapters を import しない。domain は自分の domain フォルダーの中だけを import する（Node.js の組み込みも npm パッケージも不可）。モジュールの外からは `src/<モジュール>/index.ts` だけを import できる。循環は不可。パーサは SWC に固定し、解析したモジュールが 0 件なら失敗にする（TypeScript 7 では既定のパーサが 0 件で素通りした。） |
| ESLint | `src/*/app/**` と `src/*/adapters/**` は complexity の上限 2。switch の分岐漏れは typescript-eslint の switch-exhaustiveness-check で落とす |
| tsconfig | strict。型検査は TypeScript 7 |

- **3 層の規則は、domain フォルダーを持つモジュールにだけ当たります。** 3 層にしないモジュール（フレームワークの流儀のままの CRUD、外部連携だけのモジュール）は、モジュールの公開の入口と循環の規則だけを受けます。
- **設定のテストもフィクスチャです。** `fixtures/project/` に合格するモジュール 1 つと、規則ごとの違反ファイルを置き、設定を流して期待どおりに赤くなるかを 1 本のテストで確かめます。
- **検査を止めるコメントは使えません。** eslint-disable のように検査を止めるコメントは lint の規則で違反にします。依存の向きの例外は、DEC を書いたときだけ設定に足せます（2026-12-13）。

## 配布と CI

配布は 2 つのパッケージで、どちらも同じリポジトリから出します。

| パッケージ | 中身 | 製品側での固定 |
| --- | --- | --- |
| npm | CLI（`whyline`）、`ledger/schema.cue`、`rules/`、`queries/`、`config/`、`templates/` | package.json に git のコミットを指定し、package-lock.json で固定 |
| APM | `apm/` 以下のスキル、フック、エージェント向けの指示 | apm.yml と apm.lock.yaml。`apm audit --ci` を `mise run check` に入れる |

- **npm の配布物は JavaScript に変換します。** Node.js は node\_modules の中の .ts を実行しないためです。`prepare` スクリプトで tsc を 1 回流すだけにし、ハーネスのリポジトリ内ではビルドなしで .ts を動かします。
- **製品側の定義ファイルは、型を npm パッケージから借ります。** `whyline check` が cue に、パッケージの `schema.cue` と製品の `ledger/*.cue` を並べて渡します。最初の段階の最後に空のリポジトリで確かめます（REQ-amv5）。
- **版を固定する依存は Node.js・typescript・cue・oxigraph の 4 つです。** 開発用に ESLint・dependency-cruiser・mise・APM の CLI が加わります。

CI は GitHub Actions のワークフロー 1 本です。

1. `mise run check` を実行し、所要時間をジョブ要約に残します。必須のチェックにします。
2. `whyline route` の結果をラベルとして PR に付けます（`gh` を呼ぶ接着）。
3. レビューの区分が「読まずにマージ」のときだけ、自動マージを有効にします。ほかの 2 つの区分は人間がマージします。
4. 検査が赤いまま人間がマージするときは、gate-override ラベルと理由のコメントを付けます。これが「止めすぎ」の件数になります。
5. paths.cue が変わった PR では、分類が変わったファイルの一覧をジョブ要約に出します（2026-12-13）。
6. レビューの区分はコミットごとの必須のステータスとして出します。自動マージは、いまの先頭のコミットでレビューの区分が「読まずにマージ」と出て、検査がすべて通ったときだけ行います（2026-12-13）。

## 実装の順序

ここの 11 段は部品どうしの依存の説明です。実際に作る順番は、各段階の Issue の依存で決めます。最初の段階は 11 の段に分け、段 3 からは「検査の PR、次に実装の PR」の順で入れます。ゲートができるまでの段 1〜2 は、すべて人間が読みます。

1. **土台。** リポジトリを作り、Node.js・cue・oxigraph の版を固定し、mise.toml と CI の骨組みを置きます。Node.js の現行 LTS で、型を外した実行・権限フラグ・oxigraph の組み合わせを確かめます。
2. **定義ファイル。** `schema.cue` と、6 つの段階の GOAL・SPEC・REQ 82 件・DEC を定義ファイルに入れます。2 段階目以降の GOAL は planned です。ここから定義ファイルが正本です。
3. **検査の芯。** kernel、`whyline check`、規則 3 本（orphan-task・cycle・unsettled-dep）とフィクスチャ、3 値の出力を入れます。
4. **コードとの対応。** ファイル名からの抽出、dangling と unverified の規則、`whyline query`（impact・pending）、実装待ちの扱いを入れます。
5. **レビューの区分。** paths.cue、差分の抽出、mixed-change の規則、`whyline route`、CI のラベルと自動マージを入れます。
6. **続きの計画。** handoff の規則と `roadmap` のクエリを入れます。
7. **`whyline guard`。** permissions の deny と `whyline guard` を入れます。
8. **骨格の設定。** `config/` の dependency-cruiser・ESLint・tsconfig と、`fixtures/project/` を入れます。
9. **雛形・スキル・配布。** `templates/`、`whyline init`、スキル 4 つ、フック、APM パッケージ、npm の配布物を入れます。
10. **計測と予算。** Issue テンプレート、`mise run metrics`、300 行と 60 秒の検査を入れます。
11. **出口の判定。** 空のリポジトリで whyline-start を実行し、最初の変更を 3 つのレビューの区分すべてで流します。REQ 33 件の合否と週次の件数を見て、GOAL-9bj3 を done にし、GOAL-m483 と GOAL-ajzv の入口を判定します。

## 実測の結果と決定の候補

設計の前提を 2026-12-06 に小さく試しました（Node.js 22.23、oxigraph 0.5.13、CUE 0.18.0）。試作のファイルはこのリポジトリには入れていません。

| 確かめたこと | 結果 |
| --- | --- |
| `urn:harness:` の IRI を変換コードなしで出せるか | 出せる。`@vocab` を `urn:harness:` にし、参照の項目を `@type: @vocab` にする |
| 閉じた定義のノードに `@id` を足せるか | そのままでは cue が弾く。内包表記で項目を写してから足す（スキーマの 1 行） |
| 権限フラグの下で oxigraph（WebAssembly）が動くか | 動く。`--allow-child-process` を外すと cue の実行が拒否される |
| node\_modules の中の .ts を実行できるか | できない（ERR\_UNSUPPORTED\_NODE\_MODULES\_TYPE\_STRIPPING）。配布物は JavaScript にする |
| 所要時間（ノード 8 個、規則 3 本） | `cue export` が約 10 ms、起動から出力までが約 0.14 秒 |
| Node.js の現行 LTS での同じ組み合わせ | 未確認。実装の段 1 で確かめる |

この文書で新しく決めたことは、定義ファイルに次の決定として入れます。どれも provisional で始めます。

| ID | 決定 | 戻しやすさ |
| --- | --- | --- |
| DEC-cn3m | 基準の型名を #Req にし、ID は REQ- に統一する | 戻しやすい |
| DEC-t7ys | 仕様と設計はボード全体を先に書き、段階は作る順番だけを決める。最初の段階は 3 層の骨格と既製の検査まで | 戻しやすい |
| DEC-51z1 | 規則と受け入れテストはファイル名の先頭に REQ の ID を持ち、抽出は中身を解析しない | 手間がかかる（ファイル名に広がる） |
| DEC-d2a0 | 先に入れた検査が実装待ちかどうかは、開いている Task の pending から導出する | 戻しやすい |
| DEC-ey9c | 権限フラグは入口がカテゴリーから付け、package.json には書かない | 戻しやすい |
| DEC-2236 | npm の配布物は JavaScript に変換し、リポジトリ内ではビルドしない | 戻しやすい |
| DEC-3cs0 | lint・依存・型・mise・CI の設定は npm パッケージに置き、雛形は読み込むだけにする | 手間がかかる（製品側の全ファイルに広がる） |
| DEC-wqjw | 後の段階は planned の GOAL として定義ファイルに入れ、見送るには DEC を必須にする | 戻しやすい |
