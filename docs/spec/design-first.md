# 設計（最初の段階）

最初の段階のキットは、定義ファイル（CUE）とコードから毎回 1 つのグラフを作り、SPARQL の規則を流して 3 値の結果を返す小さな CLI と、それを新しいプロジェクトに据え付ける雛形・スキル・フックの組です。ツールは 6 つ（check・guard・route・query・init・test）で、規則・クエリ・lint の設定はデータとして足します。GOAL-m483 以降の部品は[設計（2 段階目以降）](design-later.md)にあります。

## 全体の流れ

入力は定義ファイルとコードの 2 つで、どちらも同じグラフに入ります。マージを止められるのは上の段（L1）だけです。レビューの区分の導出とクエリ（L2）は、検査を通ったグラフだけを読みます。

## リポジトリの構成

人間が所有する正本（L0）は `ledger/`・`paths.cue`・`rules/`・`queries/` の 4 か所です。コードは `src/` にあり、L1 の実行スクリプトは `src/kernel/` とツール 2 つだけです。

```
whyline/
  ledger/        L0 定義ファイル（package ledger）。型は schema.cue
  paths.cue      L0 パスの分類
  rules/         L0 検査の規則（1 規則 1 ファイル、製品にも配る）
  queries/       L0 クエリ
  config/        L0 製品に配る設定（Oxlint、dependency-cruiser、tsconfig、mise、CI）
  templates/     init が置く雛形（人が書き足す場所と、config を読み込む薄いファイル）
  fixtures/      規則ごとの合格と違反、3 層の見本を確かめる小さなプロジェクト
  acceptance/    受け入れテスト
  src/           入口の main.ts、L1 共通部の kernel/、ツールの tools/
  apm/           APM パッケージ（スキル、フック、エージェント向けの指示）
```

規則と受け入れテストの抽出元は[決定の定義](../../ledger/decisions.cue)の DEC-51z1 を参照してください。

## ツールの一覧と権限

[CLI](../../src/main.ts) から使えるツールは次の 6 つです。計測は専用のツールを作らず、gh と mise で済ませます。

| 呼び方 | カテゴリー | 層 | 入力 | 出力 |
| --- | --- | --- | --- | --- |
| `whyline check` | 検査 | L1 | 定義ファイル、ファイル名、git の差分 | 違反 1 件 1 行と終了コード |
| `whyline guard` | guard | L1 | フックの JSON（標準入力） | 拒否と理由、コマンドを評価できないときの知らせ、それ以外は出力なし |
| `whyline route` | 導出 | L2 | 検査を通ったグラフ | レビューの区分と理由の JSON 1 行 |
| `whyline query <名前> [ID]` | クエリ | L2 | 検査を通ったグラフ、`queries/<名前>.rq` | 結果の行 |
| `whyline init` | 生成 | L2 | `templates/` | リポジトリ内のファイル（あるものは触らない） |
| `whyline test` | 接着 | L3 | 定義ファイル、実装待ちの印、`acceptance/` のテスト | 実装待ち・違反の報告と集計（JSON）、終了コード |
| `mise run check` | 接着 | L3 | — | whyline check、tsc、Oxlint、dependency-cruiser、実装待ちを理解する受け入れテストの実行、apm audit を順に呼ぶ。CI もローカルもこの 1 つを呼び、node --test を直接は呼ばない |
| `mise run metrics` | 接着 | L3 | gh の出力 | 週次の 3 指標 |

- **各ツールは `meta` を 1 つ export します。** `export const meta = { name: "check", category: "check" } as const satisfies ToolMeta` の形で、型検査がカテゴリーの書き間違いを弾きます。
- **ツールの権限の決め方**は[決定の定義](../../ledger/decisions.cue)の DEC-ey9c と[要求の定義](../../ledger/specs.cue)の REQ-ndrt、実際の対応は[権限の定義](../../src/kernel/permissions.ts)を参照してください。
- **読むだけの 4 つは同じ権限です。** リポジトリの読み取りと、cue・git の実行だけを許します（`--permission --allow-fs-read=<リポジトリ> --allow-child-process`）。生成の `init` だけ、リポジトリの中への書き込みが加わります。通信が要るツールは最初の段階にありません。
- **子プロセスの許可は抜け道になりえます。** Node.js の権限は子プロセスに及ばないので、これは誤操作を防ぐ仕切りであり、悪意あるコードは防げません。
- **L2 のツールは kernel の `loadGraph()` だけからグラフを受け取ります。** `loadGraph()` は cue vet が落ちていれば「評価できない」を返すので、検査を通っていない定義ファイルから導出することはありません。`init` はグラフを読みません。

## 定義ファイルのスキーマとグラフの語彙

型は閉じた定義で、余計な項目は `cue vet` が弾きます。JSON-LD は同じファイルから書き出し、変換コードは持ちません。型と書き出しの正本は `ledger/schema.cue` です。GOAL の `after` は先行する GOAL、`entry` は入口の条件、`deferred_by` は見送りの決定（DEC）です。参照先の種類は型で縛ります（`#GoalID` など）。`depends_on` だけは、決定がどの種類にも依存できるよう `#ID` のままです。

実装待ちの印の置き方と、1 件 1 ファイルにする理由は[決定の定義](../../ledger/decisions.cue)の DEC-c5p5 を参照してください。`cue vet ./ledger` は下のディレクトリを読まないので、検査の入口では `ledger/` と `ledger/pending/` のファイルを並べて cue に渡します（[ファイルの集め方](../../src/kernel/graph.ts)）。

ツールのカテゴリーは全部で 7 つです（guard、check、derive、generate、query、effect、glue）。最初の段階で使うのはこのうち 6 つで、`effect` に当たるツールはありません。

[`whyline test`](../../src/tools/test.ts) は、実装待ちのテストの型検査とプロジェクトの受け入れテストの実行をつなぐため、接着（`glue`）に当たります。プロジェクトのテストは一時ファイルやネイティブアドオンを使うことがあるので、`whyline test` には従来どおり Node.js の権限フラグによる制限を加えません。信頼できるプロジェクトでのみ実行してください。

グラフのノードと辺は次のとおりです。定義ファイルから来るものと、コードから抽出するものが同じグラフに入ります。

| ノード | 出どころ | 辺 |
| --- | --- | --- |
| Goal・Group・Req・Decision | 定義ファイルの `cue export -e jsonld` | Group `reqs` Req、Req `goal` Goal、Goal `after` Goal、Goal `deferred_by` Decision、Decision `depends_on` 任意のノード |
| Test | `acceptance/` のファイル名 | Test `verifies` Req |
| Change | `git diff --name-only <基準>` と paths.cue | Change `touches` パス。パスごとに側（検査・実装）と行数を持つ |

- **`id` は短い ID の文字列として残します。** 規則は `?id` を返すだけで、出力用に IRI を切り詰める処理が要りません。
- **型は 3 つの追加項目をまだ持ちません。** 人間の発言の欄、名前の候補と却下、前提（#Assumption）は v1 で必要になったら DEC を付けて足します。

## 検査の段取りと規則

検査の流れは [`whyline check` の実装](../../src/tools/check.ts)を参照してください。グラフは毎回メモリ上に作り直し、ファイルやキャッシュに残しません。出力の形、評価できないときの条件、実装待ちの扱いは[要求の定義](../../ledger/specs.cue)の REQ-fk92・REQ-zdez・REQ-8nye にあります。受け入れテストの実行は [#21](https://github.com/hyt-sasaki/whyline/issues/21) にあります。

規則は SPARQL の 1 ファイルで、`?id`・`?message`・`?fix` の行を返し、0 行なら「見つからず」です。直し方も問い合わせの中に書くので、事前の導き（直し方）と事後の検査が同じファイルに並びます。書き方は `rules/` の各ファイルを見てください。

| 規則 | REQ | 違反になるもの | 問い合わせの要点 |
| --- | --- | --- | --- |
| cycle | REQ-mmw4 | 循環する決定 | `?d :depends_on+ ?d` |
| unsettled-dep | REQ-zs6k | agreed 以外に依存する agreed の決定 | `:depends_on+` の先の `:status` |
| dangling | REQ-nwaz | 存在しない ID への参照 | IRI を指す辺の先に型がない |
| unverified | REQ-f8py | active か done の GOAL に属し、`verify` が `test` なのに受け入れテストがない REQ と SPEC | `acceptance/` からの `:verifies` がない |
| mixed-change | REQ-2cmn | 検査側と実装側の両方に触れる差分 | Change の `touches` に両方の側がある |
| handoff | REQ-d6aq | active の GOAL がないのに、見送りの決定もなく残っている着手可能な planned の GOAL | `:after` の先がすべて done で `:deferred_by` がない |

クエリのうち、`impact` のたどり方は[要求の定義](../../ledger/specs.cue)の REQ-e3mf に移しました（[#38](https://github.com/hyt-sasaki/whyline/issues/38)）。`pending` は実装待ちの REQ を返す案です。実装済みの検査では、このクエリを経由しません。`roadmap` は、完了条件を満たした active の GOAL、着手できる planned の GOAL、見直し条件を持つ決定を返す案です。

GOAL の完了条件と DEC の見直し条件は、自然文のほかに、通るべき REQ の一覧と日付を持つ欄に書きます。`roadmap` はこの欄を使って、完了条件を満たした GOAL と見直しの時期に来た決定を判定します。期限を過ぎたものは知らせるだけで、検査は落としません。

標準ルール（whyline 本体に入っているルール）は利用者のリポジトリでも実行しますが、合格しても、要件を確認したことにはなりません。確認の方法（`verify`）に選べるのは、受け入れテストで確かめる `test` と、人が確かめる `manual` だけです。whyline 自身のリポジトリでも同じで、標準ルールの要件にも受け入れテストを置きます。利用者のリポジトリの `rules/` は読みません（[SPEC-xwdv](../../ledger/specs.cue)）。定義ファイルに独自の検査を足したいときは、CUE の制約か受け入れテストで書きます。

- **規則ごとに、フィクスチャと受け入れテストを置きます。** `fixtures/<REQ>/` に `pass.cue` と `fail.cue` を置き、node:test の 1 本が全規則を流して、pass は 0 行、fail は 1 行以上を確かめます。同じ 1 本が、同じ ID の受け入れテストがあることも確かめます。受け入れテストは `fail.cue` を置いたリポジトリで `whyline check` を動かすので、規則が呼ばれなくなったことにも気づけます。
- **新しい規則には実例が要ります。** 規則の PR は「全部読む」の区分なので、不整合の実例（inconsistency の Issue 番号）が本文にあるかを人間が確かめます。最初の 7 本は実例がまだないので、採用の決定（DEC）を根拠にします。

## レビューの区分の導出と `whyline guard`

パスの分類は `paths.cue` の 1 か所に書きます。検査も、レビューの区分の導出も、編集時の `whyline guard` も、これを `cue export` した JSON を読みます。

```cue
package paths

// 全部読む：検査そのもの
check: ["rules/**", "fixtures/**", "src/main.ts", "src/kernel/**", "src/tools/check.ts", "src/tools/guard.ts",
	"ledger/schema.cue", "paths.cue", ".github/**", "apm/**", "mise.toml", "package.json", "package-lock.json",
	"oxlint.config.ts", ".dependency-cruiser.cjs", "config/**", "templates/**"]
// 全部読む：戻しにくい所。空で始め、DEC とともに足す
hard: []
// 要求とテストの差分だけ読む
contract: ["ledger/**", "acceptance/**", "queries/**"]
auto_max_lines: 400
```

- **レビューの区分は重いほうを採ります。** `check` か `hard` に 1 つでも当たれば「全部読む」、`contract` に当たるか実装の差分が 400 行を超えれば「要求とテストの差分だけ読む」、それ以外は「読まずにマージ」です。
- **パターンの照合は Node.js 標準の `path.matchesGlob` を使います。** 自前の照合は書きません。
- **`whyline guard` は編集とシェルのコマンドを判定します。** ブランチで実装側と検査側の片方だけを変えているとき、もう片方を編集しようとすると拒否します（REQ-avk3）。今の PreToolUse フックは編集時だけ動き、`Bash` の呼び出しを加える作業は [#298](https://github.com/hyt-sasaki/whyline/issues/298) で扱います。
- **コマンドの判定には、手元の `origin/main`、なければ `main` の先端を PR の基点として使います。** 基点の `policy/` にある Rego の決まりは、作業フォルダーで削除しても効きます。決まりがなければ、シェルの読み解きも OPA の起動もせず、何も出力しません。決まりがあれば、たとえば `xargs git clean -fd` を unbash で読み解き、前置きの `xargs` と本体の `git clean -fd` を分けて OPA に渡します（入力の版は 1、REQ-k602）。OPA が `data.policy.deny` を評価し、理由が 1 つでもあれば、`guard` はそのすべてを添えてコマンドを拒否します（REQ-hq6t）。
- **プロジェクトは[キットの推奨](../../rules/policy/shell.rego)を `policy/` で 1 つずつ選べます（REQ-b8mt）。** 対象は強制 push、`git reset --hard`、`git clean`、作業フォルダーの外を消す `rm -rf` です。この 4 つの推奨は、`git push --force-with-lease` と一覧を出すだけの `git clean -n` を拒否しません。
- **選んだ決まりを評価できないときは、コマンドを止めずに毎回理由を知らせます（REQ-p8th）。** たとえば OPA がなければ、`guard` は `additionalContext` に理由を入れ、終了コード 0 を返します。基点が手元にないときは、作業フォルダーに `policy/` があれば知らせます。`whyline check` は作業フォルダーの `policy/` を調べ、決まりを評価できない場合やキットにない推奨を選んだ場合に終了コード 2 を返します。決まりがなければ、標準エラーに「コマンドの決まり：なし」と出します。
- **`whyline guard` の速さ。** 上限は、最初の 1 回が 200 ms、2 回目からが 120 ms です。最初の 1 回は、Node.js が TypeScript を変換する時間が加わるので分けます。コマンドを止める判定にも同じ上限を当てます。測るときは、フックの設定に書いたコマンドを 15 回動かし、中央値を取ります。mise が道具を探す時間も含めます。超えたときは、上限を変えずに管理者に知らせます。機械によって時間が変わるので、テストでは落としません。`whyline guard` は mise を通さず、フックから Node.js を権限フラグ付きで直接起動します。
- **`whyline guard` は、変数、スクリプトの中身、Git の別名に隠れた操作までは判定できません。** 強制 push を止める最後の守りは GitHub のルールセットに置きます。
- **分類にないパスは「全部読む」にします。** 実装の側も paths.cue に `implementation` として書き、どれにも当たらないパス（ルートの CLAUDE.md など）は重いほうの区分に回します。
- **paths.cue の先頭そのものも検査します。** 書き方の誤りは定義ファイルの形で、何にも当たらない先頭は REQ-8x8h で、`whyline check` が違反にします。どの先頭にも当たらないファイルは、REQ-zvpj で違反にします。
- **検査が呼ぶファイルも検査側です。** フックの設定、mise のタスク、package.json の scripts から呼ばれるファイルと、受け入れテストが import したり読んだりするファイルを、`whyline check` がたどって検査側に加えます。ワークフローの run: 行から呼ばれるファイルは保留です。
- **大きさは行数とバイト数の両方で見ます。** 上限と削除の数え方は[決定の定義](../../ledger/decisions.cue)の DEC-km0x を参照してください。モジュールごとに 1 日の合計を知らせる仕組みは保留です。
- **`whyline guard` が比べる元は PR の基点です。** 基点は作業の始めに 1 回だけ取得し、呼ばれるたびには取りに行きません。編集先のパスはリンクをたどった実体で判定します。編集を止めない場合と、判定できないときの扱いは[要求の定義](../../ledger/specs.cue)の REQ-avk3 を参照してください。
- **生成されたファイルは、生成元と同じ分類として扱います。**
- **実装の PR が実装待ちの印に対してできること**は、[要求の定義](../../ledger/specs.cue)の REQ-8nye を参照してください。

## 雛形と init

`whyline init` が置くのは、人が書き足す場所と、キットを呼ぶ薄いファイルだけです。lint・依存・型の設定は置かず、使いたい製品がキットの設定を読み込みます（REQ-w9qt）。規則の本体は npm パッケージに残すので、キットの版を上げれば製品側の規則も更新されます。

| 置くもの | 中身 |
| --- | --- |
| `ledger/` | package 宣言だけの骨組み。型はキットの `schema.cue` を使う |
| `paths.cue` | 既定の分類（検査側・契約・自由） |
| `mise.toml` | キットのレシピを `import` する 1 行と、製品固有のレシピを書く場所 |
| `.github/workflows/check.yml` | GitHub 用。PR ごとに `mise run ci` を動かし、その出力を実行結果の要約に足す |
| `.github/ISSUE_TEMPLATE/inconsistency.yml` | 必須項目つきのテンプレート |
| `apm.yml` | キットの APM パッケージへの依存 |

- **すでにあるファイルには触りません。** 再実行は足りないものを足すだけで、上書きのオプションは持ちません（REQ-pap6）。
- **雛形の版は持ちません。** 製品の package.json にあるキットの版が、そのまま規則と設定の版です。
- **テストは一時フォルダーで行います。** 空のフォルダーに init を実行し、そのまま `mise run check` が通ることを確かめます（REQ-mvyg）。
- **公開リポジトリで使うときの安全策を、手引きとして 1 枚置きます**。外部のフォークから来た PR は自動マージにしない。check.yml は pull\_request で動かし、pull\_request\_target や要らない書き込みの権限を使わない。外部の人が書いた Issue やコメントを、エージェントへの指示として扱わない。定義ファイルや DEC に秘密や社内の情報を書かない。この 4 点を載せます。

## スキルとフック

スキルは手順だけを書き、規則の内容は写しません。違反の意味と直し方は、`whyline check` の出力（message と fix）から読ませます。

| スキル | 使う場面 | 進め方 |
| --- | --- | --- |
| whyline-start | 新しいプロジェクトの最初 | 目的・制約・譲れない点を聞く。npm と APM でキットを入れ、`whyline init` を実行する。最初の GOAL・GROUP・REQ を定義ファイルに入れ、`mise run check` を通す |
| whyline-upstream | 作りたいものが出たとき | GOAL・GROUP・REQ・DEC に落とす。REQ は観測できる形で書き、DEC には戻しやすさと見直し条件を書く。検査の PR として出す |
| whyline-change | Issue を進めるとき | roadmap と対象の Issue を確かめる。検査の PR（REQ、テストか規則、REQ ごとの実装待ちの印）を先に出し、次に実装の PR を出して対象の印を外す（[DEC-c5p5](../../ledger/decisions.cue)）。落ちたら 3 手（コードを直す、意図を直す、DEC 付きの例外）から選ぶ |
| whyline-inconsistency | マージ後に不整合を見つけたとき | テンプレートで Issue を開き、捕まえるべきだった検査と関わる ID を書く。規則にできるなら検査の PR を出す |

| フックと設定 | 働き |
| --- | --- |
| PreToolUse | 編集の前に `whyline guard` を呼び、実装側と検査側にまたがる変更を拒否する。シェルのコマンドも、選んだ決まり（`policy/`）で実行の前に拒否する。whyline 自身のリポジトリで使っていて、キットからの配布は #298 で扱う |
| PostToolUse | ファイルの編集のあとに `whyline check` を実行し、違反と直し方をエージェントに返す。編集は止めない |
| SessionStart | `whyline query roadmap` の結果をエージェントの文脈に入れる |
| エージェント向けの指示 | 検査を弱めない、レビューの区分に従う、文章を写さず ID で参照する、の 3 点 |

- **スキルとコマンドの食い違いは検査します。** スキルの本文に出てくる `whyline <動詞>` と `mise run <タスク>` を、CLI の動詞一覧と `mise tasks` に突き合わせるテストを 1 本置きます（REQ-tv22）。
- **APM が Claude Code のフックと permissions を配れるかは未確認です。** 配れなければ、`whyline init` が `.claude/settings.json` を置きます。実装の段 9 で確かめます。

## 構造を守る受け入れテストと 3 層の見本

構造の決まりは全員には当てません。製品が守りたい性質を REQ に書き、道具を呼ぶ受け入れテストで確かめます。`whyline` に専用の仕組みは足しません。

- **1 つの `test()` で 3 つを確かめます。** わざと違反させた見本で狙った規則名とファイル名が出ること、本物の `src/` で違反が出ないこと、見本を除いて 1 件以上のファイルを対象の場所で調べたことです。どれかが欠けると、何も調べない設定、設定が壊れて落ちただけの結果、コードが対象の外へ移ったことのどれかを見逃します。
- **終了コードだけで判定しません。** dependency-cruiser は違反の件数を終了コードにするので 256 件で 0 に戻り、TypeScript 7.0 では 1 件も読まずに 0 で終わります（実測）。出力の規則名とファイル名を読みます。
- **道具の設定は検査側です。** 受け入れテストに書いた設定ファイルは `whyline check` がたどって検査側に数えます。設定が `extends` で読むファイルまではたどりません。`oxlint.config.ts`・`.dependency-cruiser.cjs`・`tsconfig.json` は、まだなくても雛形の `paths.cue` に検査側として書いておきます（ルートのファイルを指す行は、ファイルがなくても違反になりません）。
- **残る穴は、設定の対象を狭める PR です。** 見本の置き場所だけを調べる設定に変えても見本は落ちるので、外れた場所の違反は通ります。設定だけの PR も「全部読む」に区分されるので、そこで人が見ます。しきい値の緩和を止める REQ-5vw6（GOAL-m483）は、対象の範囲を含みません。含めるかは GOAL-m483 の入口で決めます。

3 層の見本は、読み込むだけで使える設定と、上の形の受け入れテスト 1 本です。どのフォルダーに当てるかは製品の設定に書き、`domain` という名前からは推測しません。

| 設定 | 見本が守ること |
| --- | --- |
| dependency-cruiser | app は adapters を import しない。domain は自分の domain フォルダーの中だけを import する（Node.js の組み込みも npm パッケージも不可）。モジュールの外からは公開の入口だけを import できる。循環は不可。TypeScript 7.1 以降で読み、読めない版では落とす |
| Oxlint | app と adapters は complexity の上限 2。switch の分岐漏れは、型を使う規則の switch-exhaustiveness-check で落とす |
| tsconfig | strict。型検査は TypeScript 7 |

- **見本はキットの中で確かめます。** `fixtures/project/` に合格するモジュール 1 つと、規則ごとの違反ファイルを置き、設定を流して期待どおりに落ちるかを確かめます。
- **検査を止めるコメントは使えません。** Oxlint には、検査を止めるコメントを無効にする設定がありません。そのため、コメントを探す検査を lint とは別に置いて違反にします。

## 配布と CI

配布は 2 つのパッケージで、どちらも同じリポジトリから出します。

| パッケージ | 中身 | 製品側での固定 |
| --- | --- | --- |
| npm | CLI（`whyline`）、`ledger/schema.cue`、`rules/`、`queries/`、`config/`、`templates/` | package.json に GitHub Release の配布ファイルの URL を指定し、package-lock.json で固定（DEC-r7wk） |
| APM | `apm/` 以下のスキル、フック、エージェント向けの指示 | apm.yml と apm.lock.yaml。`apm audit --ci` を `mise run check` に入れる |

- **npm の配布形式と理由**は[決定の定義](../../ledger/decisions.cue)の DEC-2236、実際の組み立て方は[`package.json`](../../package.json)の `prepack` を参照してください（[#20](https://github.com/hyt-sasaki/whyline/issues/20)）。
- **製品側の定義ファイルは、型を npm パッケージから借ります。** `whyline check` が cue に、パッケージの `schema.cue` と製品の `ledger/*.cue` を並べて渡します。最初の段階の最後に空のリポジトリで確かめます（REQ-amv5）。
- **版を固定する依存は Node.js・typescript・cue・oxigraph の 4 つです。** 開発用に Oxlint・dependency-cruiser・mise・APM の CLI が加わります。

CI は GitHub Actions のワークフロー 1 本です。

1. `mise run check` を実行し、所要時間をジョブ要約に残します。必須のチェックにします。
2. `whyline route` の結果をラベルとして PR に付けます（`gh` を呼ぶ接着）。
3. レビューの区分が「読まずにマージ」のときだけ、`main` の workflow が自動でマージします。GitHub の自動マージの予約は使いません。ほかの 2 つの区分は人間がマージします。whyline 自身では、`src/` か `apm/` を変えた PR も人間がマージします。
4. 検査が赤いまま人間がマージするときは、gate-override ラベルと理由のコメントを付けます。これが「止めすぎ」の件数になります。
5. paths.cue が変わった PR では、分類が変わったファイルの一覧をジョブ要約に出します。
6. レビューの区分はコミットごとの必須のステータスとして出します。自動マージは、いまの先頭のコミットでレビューの区分が「読まずにマージ」と出て、検査がすべて通ったときだけ行います。マージの直前に区分を `main` の道具で出し直し、確かめたコミットを指定してマージします。

## 実装の順序

ここの 11 段は部品どうしの依存の説明です。実際に作る順番は、各段階の Issue の依存で決めます。最初の段階は 11 の段に分け、段 3 からは「検査の PR、次に実装の PR」の順で入れます。ゲートができるまでの段 1〜2 は、すべて人間が読みます。

1. **土台。** リポジトリを作り、Node.js・cue・oxigraph の版を固定し、mise.toml と CI の骨組みを置きます。Node.js の現行 LTS で、型を外した実行・権限フラグ・oxigraph の組み合わせを確かめます。
2. **定義ファイル。** `schema.cue` と、6 つの段階の GOAL・GROUP・REQ・DEC を定義ファイルに入れます。2 段階目以降の GOAL は planned です。ここから定義ファイルが正本です。
3. **検査の芯。** kernel、`whyline check`、決定の循環と依存を調べる規則とフィクスチャ、3 値の出力を入れます。
4. **コードとの対応。** ファイル名からの抽出、dangling と unverified の規則、`whyline query`（impact・pending）、実装待ちの扱いを入れます。
5. **レビューの区分。** paths.cue、差分の抽出、mixed-change の規則、`whyline route`、CI のラベルと自動マージを入れます。
6. **続きの計画。** handoff の規則と `roadmap` のクエリを入れます。
7. **`whyline guard`。** 編集先と、プロジェクトが選んだコマンドの決まりを判定します。
8. **3 層の見本。** `config/` の dependency-cruiser・Oxlint・tsconfig と、`fixtures/project/` を入れます。
9. **雛形・スキル・配布。** `templates/`、`whyline init`、スキル 4 つ、フック、APM パッケージ、npm の配布物を入れます。
10. **計測と予算。** Issue テンプレート、`mise run metrics`、300 行の検査を入れます。検査全体の時間は、落とさずに週次の点検で報告します。
11. **完了条件の判定。** 空のリポジトリで whyline-start を実行し、最初の変更を 3 つのレビューの区分すべてで流します。GOAL-9bj3 の REQ の合否と週次の件数を見て、GOAL-9bj3 を done にし、GOAL-m483 と GOAL-ajzv の着手条件を判定します。

## 実測の結果

設計の前提を 2026-12-06 に小さく試しました（Node.js 22.23、oxigraph 0.5.13、CUE 0.18.0）。試作のファイルはこのリポジトリには入れていません。

| 確かめたこと | 結果 |
| --- | --- |
| `urn:harness:` の IRI を変換コードなしで出せるか | 出せる。`@vocab` を `urn:harness:` にし、参照の項目を `@type: @vocab` にする |
| 閉じた定義のノードに `@id` を足せるか | そのままでは cue が弾く。内包表記で項目を写してから足す（スキーマの 1 行） |
| 権限フラグの下で oxigraph（WebAssembly）が動くか | 動く。`--allow-child-process` を外すと cue の実行が拒否される |
| node\_modules の中の .ts を実行できるか | できない（ERR\_UNSUPPORTED\_NODE\_MODULES\_TYPE\_STRIPPING）。配布物は JavaScript にする |
| 所要時間（ノード 8 個、規則 3 本） | `cue export` が約 10 ms、起動から出力までが約 0.14 秒 |
| Node.js の現行 LTS での同じ組み合わせ | 未確認。実装の段 1 で確かめる |

この文書で決めたことは、定義ファイル（`ledger/decisions.cue`）の DEC-cn3m・DEC-h2vq・DEC-51z1・DEC-d2a0・DEC-ey9c・DEC-2236・DEC-p6zk・DEC-wqjw にあります。
