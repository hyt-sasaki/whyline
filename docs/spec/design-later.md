# 設計（2 段階目以降）

最初の段階の後に作るものの作り方です。最初の段階の設計（グラフは 1 つ、結果は 3 値、ツールはカテゴリーを宣言、規則は 1 ファイル 1 本）をそのまま使い、足すものだけを書きます。**ここの内容は机上の設計で、最初の段階のような実測はしていません。** 実測が要る所は節ごとに「未検証」と書いています。

## 最初の段階が先に固定する継ぎ目

後の段がはまるように、最初の段階の実装で次の 6 つを守ります。これが崩れると後の段を作り直すことになるので、最初の段階の受け入れテストに含めます。

| 継ぎ目 | 最初の段階での形 | 後で使う段 |
| --- | --- | --- |
| グラフは 1 つ | 定義ファイルの書き出しと、コードからの抽出を、同じ語彙の JSON-LD に合流させる。抽出役は「ノードの配列を返す関数」の一覧で、足すだけで増える | GOAL-m483、GOAL-1vh3、GOAL-ajzv |
| ID の種類 | 接頭辞の一覧は schema.cue の 1 か所。種類を足しても規則は変わらない | GOAL-ajzv（TERM、LSN、ASM、OPP） |
| 結果は 3 値 | 違反・見つからず・評価できない。GOAL-m483 で「例外」を表示用の第 4 の印として足すが、終了コードは変えない | GOAL-m483、GOAL-wcvg |
| 規則の入れ物 | 規則は `rules/REQ-xxxx.<名前>.rq` と合否のフィクスチャ。段を指定する欄を `meta` に持てる | GOAL-ajzv（頻度）、GOAL-hnsk（外す判断） |
| ツールのカテゴリー | 新しいツールは 7 カテゴリーのどれかを宣言するだけで権限が決まる | すべて |
| 雛形は読み込み | lint・依存・型の設定は npm パッケージ側。規則を足しても製品側のファイルは変わらない | GOAL-m483、GOAL-1vh3、GOAL-ajzv |

## 状態遷移を宣言して検査できる（GOAL-m483）

### 宣言の形

キットが `@whyline/kit/domain` として 2 つの関数を配ります。どちらも実行時には受け取った値をそのまま返すだけで、型で ID を強制します。

```ts
// src/order/domain/workflow.ts
import { defineWorkflow } from "@whyline/kit/domain";

export const orderFlow = defineWorkflow({
  name: "order",
  initial: "draft",
  final: ["paid", "cancelled"],
  transitions: {
    place:  { from: "draft",  to: "placed",    req: "REQ-7k3m", run: place },
    pay:    { from: "placed", to: "paid",      req: "REQ-8n2p", run: pay },
    cancel: { from: "placed", to: "cancelled", req: "REQ-9q4r", run: cancel },
  },
});
```

```ts
// src/order/domain/payment.ts
import { defineExtensionPoint } from "@whyline/kit/domain";

export const paymentMethod = defineExtensionPoint({
  name: "payment-method",
  dec: "DEC-3h5j",
  contract: paymentContract, // 各種類が満たすことを確かめる関数
  variants: { card, bank },
});
```

- **ID は型で必須にします。** `req` の型は `` `REQ-${string}` ``、`dec` は `` `DEC-${string}` `` です。実在するかは、抽出後に最初の段階の「宙吊り参照」の規則がそのまま確かめます。新しい規則は要りません。
- **状態の型は domain の外で作れません。** 状態の型には、domain が外に出さない記号（unique symbol）の印を付けます。外からは型として参照できますが、値は遷移の関数を通してしか得られません（REQ-2sa6）。確かめるのは tsc です。
- **遷移の関数は同期で純粋です。** `run` の型は `(状態, 入力) => 状態 | 拒否` で、Promise を返せません。domain での `async`、`Date.now`、`Math.random` は ESLint の既存の規則（no-restricted-syntax、no-restricted-globals）で落とします（REQ-3k90）。I/O の import は最初の段階の依存の規則がすでに止めています。
- **ポートは load と save、それに名前付きの問い合わせだけです。** キットが `Repo<状態>` の型（load・save）と `defineQuery({ name, req, run })` を配ります。app が使えるポートの型をこの 2 つに限り、それ以外の形のポートは型エラーになります（REQ-3qw6）。

### 抽出

1. `whyline check` の抽出の段で、子プロセスが `src/*/domain/index.ts` を import します。権限は読み取りだけです。
2. 公開された値のうち `defineWorkflow` と `defineExtensionPoint` と `defineQuery` が返したもの（キットが付ける印で見分けます）から、Workflow・State・Transition・ExtensionPoint・Variant・Query のノードを作ります。
3. ノードは最初の段階と同じ JSON-LD に合流し、メモリの中だけに置きます。ファイルには書きません（REQ-26ed）。
4. import が失敗したら、そのモジュールの規則はすべて「評価できない」になり、終了コードは 2 です（REQ-2htc）。

試作で確かめたこと（2026-12-06 で採用）：製品側の `.ts` は Node.js の型の取り除きでそのまま import できた（抽出は中央値 139 ms）。条件は、製品側の tsconfig に `erasableSyntaxOnly` を入れること（雛形に含めます）と、domain が相対 import に拡張子を書くことです。`enum` は使えません。Node.js の権限フラグでは通信を止められなかったので、CI では抽出を OS の隔離（コンテナやネットワーク名前空間）の中で走らせます。手元では、新しい Node.js で止まるかを GOAL-m483 の最初に確かめます。

### 足す規則と検査

| REQ | 何で確かめるか | 中身 |
| --- | --- | --- |
| REQ-3rch 到達可能性 | SPARQL の規則 1 本 | 初期状態から遷移を辿って届かない State、終了状態へ届かない State を返す。プロパティパスで 10 行ほど |
| REQ-43k0 種類による分岐 | ESLint（no-restricted-syntax）の設定 | 抽出した拡張点の判別キーに対する `switch` と比較を、拡張点のディレクトリの外で禁止する。設定は npm パッケージ側で、抽出結果から組み立てる |
| REQ-47v0 モジュールをまたぐ直書き | ESLint（no-restricted-syntax）の設定（2026-12-13 改め） | 抽出した状態名・種類名が、別のモジュールのソースで比較や `case` の値として現れたら違反。代入やログは対象にしない（2026-12-12 改め）。設定は REQ-43k0 と同じく npm パッケージ側で、抽出結果から組み立てる。構文木で見るので、コメントや長い文字列の一部には当たらない（2026-12-13 改め） |
| REQ-4p1a 対象のモジュール | SPARQL の規則 1 本 | `src/<モジュール>` に domain がなく、そのモジュールを対象にした DEC もなければ違反。モジュールの一覧はディレクトリから抽出する |

未検証：ESLint の設定を抽出結果から組み立てる所です。抽出が先、lint が後という順番を `mise run check` の中で固定します。短い名前（例 `open`）で REQ-47v0 が誤検知する可能性があり、4 文字未満の名前は対象外にする案です。試作では、比較と case に限るとサンプル 8 ファイルで誤検知が 0 件でした。対照例では、注文と無関係な比較が 1 件誤検知になりました（2026-12-06）。比較相手の型や判別キーでの絞り込みは GOAL-m483 で試します。

### 例外

決定に、例外の一覧を持たせます。新しい種類は作りません。

```cue
#Decision: {
  // …最初の段階の項目…
  exceptions?: [...{
    rule:   #ID            // 破ってよい規則の REQ
    target: string         // 対象のパス
    hash:   =~"^sha256:"   // 例外を認めた時点の対象の内容
  }]
}
```

- **照合は check の最後に 1 回です。** 違反の（rule, target）が例外と一致し、対象の今のハッシュも一致すれば、その違反の verdict を `excepted` にして表示だけします。終了コードには数えません（REQ-4tqd）。
- **対象が変わると失効します。** ハッシュが違えば例外は効かず、違反は止まります。メッセージに「例外 DEC-xxxx は対象の変更で失効」と出します（REQ-5vp6）。
- **lint と依存の違反も同じ形にそろえます。** ESLint と dependency-cruiser の JSON 出力を、最初の段階の違反 1 行の形（rule・verdict・id・message・fix）に変換する薄い変換を check に足します。rule は対応する REQ の ID です。
- **弱める抜け道は 2 か所で塞ぎます。** ESLint は `noInlineConfig` と `reportUnusedDisableDirectives` を有効にし、無効化コメントを効かなくします。`whyline guard` は、実装のブランチでの lint・依存・tsconfig の設定の編集を拒否します（REQ-5vw6）。これらの設定は最初の段階ですでに「全部読む」の区分のパスです。

### 足すツールとスキル

| 名前 | カテゴリー | 内容 |
| --- | --- | --- |
| `whyline init workflow <モジュール>` | generate | 宣言、遷移のテスト、ポートの雛形を置く。既存のファイルは上書きしない |
| `whyline query structure <モジュール>` | query | グラフから、状態・遷移・拡張点・結び付く REQ と DEC を文章にして返す |
| whyline-change スキルの追記 | — | 検査が落ちたときの 3 つの手（コードを直す、意図を直す、決定つきの例外を求める）と、それぞれの手順 |

## モジュールごとのコードの劣化を定期的に見直せる（GOAL-1vh3）

### 計測

`whyline review`（カテゴリーは derive）が、次の 4 つの入力からモジュールごとの表を作ります。自前の解析は書きません。

| 入力 | 取り方 | 使い道 |
| --- | --- | --- |
| 依存のグラフ | dependency-cruiser の JSON 出力 | 結合の強さ（内部型の参照 > 関数呼び出し > 型だけ）と距離（同じモジュール < 別のモジュール） |
| 複雑さ | ESLint を計測用の設定（上限なし、数値を出す）で実行 | モジュールごとの合計と最大 |
| 例外の数 | グラフ（DEC の exceptions） | モジュールごとの件数 |
| 変更回数 | `git log --first-parent review/last..HEAD --name-only` | 変わりやすさ |

- **基準はタグ `review/last` です。** 同じ計測をタグの時点（git worktree）と今とで行い、差を「劣化」とします。DEC を付けて受け入れた劣化は、タグが進むことで基準に入ります。
- **順位は 劣化 × 変更回数 です。** 式と件数（20 件、上位 3 件）は `review.cue` の 1 か所に置き、見直し条件（レビュー 2 回後）を持つ DEC に結び付けます。roadmap のクエリがその条件を出します（REQ-9rsr）。
- **差分ごとに止めるのは例外の件数だけです。** check が、タグの時点の件数と比べて増えていれば違反にします（REQ-92ng）。

未検証：dependency-cruiser の出力から「強さ」をどこまで区別できるか。区別できなければ、強さは 2 段（値の import か、型だけの import か）に落とします。

### 回し方

1. main への push ごとに、GitHub Actions が `review/last` からの最初の親のマージ数を数えます。
2. 20 件以上なら `whyline review` を実行し、結果の JSON を渡して Claude Code を起動します。Claude Code が上位 3 件を、数値と対象のファイルを添えて review ラベルの Issue にします。
3. 人間が Issue ごとに、直すか、DEC を付けて閉じるかを選びます。
4. review ラベルの Issue がすべて閉じたら、Actions がタグを進めます（REQ-8z88）。

Issue を開くのとタグを進めるのは外への作用なので、ツールには入れず、Actions のジョブ（L3）に置きます。`whyline review` 自体は読むだけです。

### 契約の差分

- **モジュールの公開の入口**：基準と今のそれぞれで、`src/<モジュール>/index.ts` の型宣言を tsc で一時ディレクトリに出し、公開された名前とシグネチャを比べます。削除と、引数・戻り値の変更を「壊す変更」とします。
- **外部 API**：OpenAPI の定義がある製品では、oasdiff の breaking の判定を使います。なければこの検査は「評価できない」ではなく対象なしです。
- **通し方**：同じ差分に、そのモジュールを `breaks` に書いた DEC があれば通します（REQ-abcq）。

未検証：型宣言の比較を文字列の差分でどこまで正しく判定できるか。誤検知が多ければ API Extractor のレポートに切り替えます。

### 止めない通知

`whyline query notices`（query）が基準と今のグラフを比べ、PR の要約に出します。合否には関わりません。

| 通知 | 判定 |
| --- | --- |
| 閉じた軸の増加（REQ-awsp） | 拡張点でない Workflow の State の集合に要素が増えた |
| domain の書き直し（REQ-bjh4） | domain のファイルで、消えた行が元の行数の半分以上 |
| 一緒に変わる組（REQ-bnem） | レビュー期間のコミットで、別のモジュールのファイルが 3 回以上同時に変わった。レビューの入力にも入れる |
| LLM のレビュー（REQ-bpjm） | CI で Claude Code がレビューし、指摘を rule-candidate ラベルの Issue にする。PR は止めない |

## 用語のずれと、仕組みに結び付かない教訓を検査できる（GOAL-ajzv）

### 足す種類

```cue
#Term:        { kind: "Term",        name: string, means: string, rejected?: [...string] }            // TERM-
#Lesson:      { kind: "Lesson",      text: string, enforced_by: [_, ...]  }                            // LSN-
#Assumption:  { kind: "Assumption",  text: string, status: "open" | "held" | "refuted", evidence?: string } // ASM-
#Opportunity: { kind: "Opportunity", text: string, assumes?: [...#ID] }                                // OPP-
#Goal:        { /* … */ assumes?: [...#ID], serves?: #ID }
```

### 検査

| REQ | 何で確かめるか | 中身 |
| --- | --- | --- |
| REQ-drdf 却下した名前 | prh（文書）と ESLint の id-denylist（識別子） | どちらの設定も、定義ファイルの書き出しから実行時に組み立てる。設定ファイルはリポジトリに置かない |
| REQ-dzt8 文書の中の ID とパス | check の中の正規表現 | Markdown から ID の書式に合う文字列と、バッククォートの中のパスを拾い、グラフとファイルの実在を確かめる |
| REQ-ezm9 案内と検査の対 | SPARQL の規則 1 本 | `must: true` の Rule に、同じ REQ の ID を名前に持つ案内ファイル（`apm/instructions/rules/REQ-xxxx.md`）があること。逆も確かめる |
| REQ-fad6 回す頻度 | check の `--stage` 引数 | 規則の `meta` の `stage`（diff・merge・periodic）で実行を絞る。モデルごとの上書きは `sensors.cue` に置き、「全部読む」の区分のパスにする |
| REQ-gkbh 教訓の結び付き | 形の検査 | `enforced_by` が空なら cue vet が落とす。参照先の実在は「宙吊り参照」の規則 |
| REQ-gvn8・gzfh 既知の失敗 | テスト用の関数と ESLint | キットの `knownFailure(issue, 期限, テスト)` で包む。期限を過ぎると、その関数が実行時に失敗する。素の skip と todo は ESLint で禁止する |
| REQ-j8mc 崩れた前提 | SPARQL の規則 1 本 | status が refuted の Assumption に `assumes` で届く active の GOAL のうち、その前提を対象にした DEC がないものを返す |
| REQ-jczd 漏れの閉じ方 | Actions のジョブ | inconsistency の Issue が閉じたとき、本文か最後のコメントに REQ・LSN・DEC のどれかの実在する ID がなければ開き直す |

「コードを定義ファイルから生成しない」の原則との関係：prh と id-denylist の設定は、cue の書き出しと同じく実行のたびに導出して捨てるもので、リポジトリには残りません。原則に反しない扱いです。

### 足すツールとスキル

- `whyline query show <ID>`（query）：ID の定義、上流（GOAL まで）、下流（Task・テスト・規則・遷移）、検証の状態を 1 画面で返します。
- whyline-upstream スキルを改訂し、目的の前に、外部と内部の制約、譲れない点、頼っている前提を聞いて、#Assumption と #Opportunity として書きます（REQ-jv5k）。
- whyline-inconsistency スキルに、閉じるときの 3 つの出口（規則を足す、教訓にする、対処しないと決める）を足します。

## 既存のコードに導入できる（GOAL-wcvg）

GOAL-m483 の例外と GOAL-1vh3 の件数のラチェットを、そのまま基準として使います。新しい仕組みは作りません。

1. `whyline init --adopt`（generate）が雛形を置きます。既存のファイルは上書きしません。
2. 続けて検査を一度実行し、出た違反をすべて、1 つの DEC（「導入時の基準」）の exceptions として `ledger/baseline.cue` に書き出します。対象のハッシュ付きです（REQ-kdzf）。
3. 3 層の規則は、`src/<モジュール>/domain` があるモジュールだけに当たります（GOAL-m483 の REQ-4p1a）。既存のコードは、モジュールを 1 つずつ 3 層に寄せた時点で対象に入ります。寄せていないモジュールには、導入時の DEC が理由として付きます（REQ-kg17）。
4. 対象を直すとハッシュが変わり、例外は失効します。直っていれば違反は出ず、例外の行は次の `--adopt --prune` で消えます。例外の件数は増やせません。
5. 導入スキル（whyline-adopt）が、この手順と、モジュールを選ぶ順番（変更回数の多い順）を案内します。

未検証：違反が数千件あるときの baseline.cue の大きさと、cue の書き出し時間です。decision-harness で実測します（REQ-kjyt）。

## 必要な所だけ検査を増やせる（GOAL-hnsk）

一括では作りません。項目ごとに入口の条件があり、満たされたものから作ります。条件は定義ファイルの GOAL-hnsk の下の SPEC に書き、roadmap のクエリに出ます。

| 項目 | 入口の条件 | 作り方 |
| --- | --- | --- |
| 検証の厚さの宣言（REQ-ne7m） | 性質かモデルで確かめたい REQ が 1 件出た | #Req に `depth: "example" \| "property" \| "model"` を足す。ファイル名の規約（`REQ-xxxx.prop.test.ts`、`REQ-xxxx.tla`）で、最初の段階の「検証のない要求」の規則を 1 本広げる |
| 性質ベースのテスト | 同上 | fast-check。テストの中身はキットが関与しない |
| TLA+ と TLC（REQ-nq55） | 並行や順序の誤りが inconsistency に 2 件出た | `specs/REQ-xxxx.tla` を TLC で実行するツール（check）。60 秒の予算を超えるものは stage を periodic にする。モデルからのコード生成は、L1 の検査と L2 の生成として、この項目の中だけで認める |
| ミューテーションテスト（REQ-p048） | テストが通るのに漏れた不整合が 2 件出た | Stryker を、指定したモジュールだけ、定期レビューの前に実行する。結果は review の入力に足す |
| 隠しシナリオ（REQ-qk5y） | エージェントがテストに合わせ込んだ実装を 1 件見つけた | 別の非公開リポジトリに置き、CI だけが取得して実行する。`whyline guard` とパスの deny でエージェントから読めなくする |
| OWL の推論（REQ-qqvf） | クエリで、種類の階層を辿る必要が出た | クエリの前段にだけ推論を入れる。規則のファイルが推論後のグラフを読むと落ちる検査を足す |
| 概念と同期（REQ-qw61） | モジュールどうしの連携が 3 か所を超えた | `defineConcept`、`defineSync` を GOAL-m483 と同じ形（宣言、抽出、規則）で足す |
| 作業キューと受信箱（REQ-qyk0） | 複数のエージェントを並行で動かし始めた | #Task に `blocked_by` と `handoff` を足し、`whyline query ready` を足す |
| 黙っている規則の整理（REQ-rym2） | レビューを 3 回終えた | check の実行ごとの規則別の違反数を CI の要約に残し、review が 3 回分を集計して、0 件の規則を挙げる |

## 全体で増える量の見積もり

ツールと規則がどれだけ増えるかの見通しです。最初の段階は設計からの数、GOAL-m483 以降は推測です。

| 段 | ツール | SPARQL の規則 | クエリ | スキル | L1 の実行スクリプトの行数 |
| --- | --- | --- | --- | --- | --- |
| 最初の段階 | 5 | 7 | 3 | 4 | 300 行以内（上限） |
| GOAL-m483 | +2 | +2 | +1 | 追記 1 | 抽出と例外の照合で増える。上限 300 行を見直す決定が要る見込み |
| GOAL-1vh3 | +1 | +1 | +1 | 0 | 増えない（review は L2） |
| GOAL-ajzv | 0 | +3 | +1 | 改訂 2 | 文書の照合で少し増える |
| GOAL-wcvg | 0（init の引数） | 0 | 0 | +1 | 増えない |
| GOAL-hnsk | 項目ごと | 項目ごと | +1 | 0 | TLC の実行スクリプトだけ |

L1 の上限 300 行は、GOAL-m483 の抽出・例外・lint 出力の変換を入れると超える見込みです。GOAL-m483 の入口で、抽出と変換を L1 の「入力の段」として別枠で数えるか、上限を上げるかを DEC で決めます。黙って超えることは REQ-tbfe が止めます。
