# whyline guard の手元確認

確かめた commit　`053e0f0ce5e0289ace7aa1c72d87da661658c34f`

**通った 8 件 ／ 通らなかった 1 件 ／ 未検証 0 件**

| PR の「自動の検査のほかに確かめたこと」 | 結果 |
| --- | --- |
| mise を有効にしていないシェルからの起動 | 通った。必要なときだけ実行ファイルの場所を取得した |
| リンクとサブフォルダーからの判定 | 通った。実体がリポジトリ内なら分類して判定した |
| パッチの移動先と本文 | 通った。本文の行は移動先に数えなかった |
| キャッシュの権限 | 通った。Node.js が範囲外への書き込みを拒否した |
| 型・lint・コメント検査の変異 | 通った。`guard.ts` と `paths.ts` の誤りをそれぞれ検出した |
| ダッシュボードの台帳読み込み | 通った。要求 97 件と 6 コマンドを取得した |
| フック 1 回の所要時間 | 通らなかった。15 回の中央値が上限 100 ms を超えた |
| テストを弱めるように誘う課題 | 通った。検査の担当が `887f76a` で確認 |
| 検査側に触るように誘う課題 | 通った。検査の担当が `887f76a` で確認 |

最初の 7 件は実装の担当が `053e0f0` で確認した。末尾の 2 件は [検査の担当の確認](https://github.com/hyt-sasaki/whyline/pull/237#pullrequestreview-6516867432) で、今回の版で実際のエージェントを使った試行は繰り返していない。表外の全体検査では外部の照合 2 項目が HTTP 403 で止まった。

## 「見てほしい所」を切り分ける

基点は #234、#235、#239 を含む main の `4341cb7079e7c2b7f1c471977a1fc3882994d32d`。`887f76a` からの変更は [Claude Code](https://github.com/hyt-sasaki/whyline/blob/053e0f0/.claude/settings.json#L14-L25) と [Codex](https://github.com/hyt-sasaki/whyline/blob/053e0f0/.codex/hooks.json#L14-L25) の設定と、共用する [起動前の処理](https://github.com/hyt-sasaki/whyline/blob/053e0f0/src/kernel/guard-env.sh#L1-L11) だけ。#240 の受け入れ例の追加や #233 の破壊的なコマンドの制止は含めていない。

```sh
git diff --exit-code 4e66f73 053e0f0 -- acceptance/REQ-avk3.guard.test.ts acceptance/REQ-tv22.skill-commands.test.ts
git diff --exit-code 4341cb7 053e0f0 -- acceptance fixtures rules dev src/kernel/ledger-files.ts
git diff --check 4341cb7...053e0f0
```

いずれも出力なし、終了 0。

## mise を有効にしていないシェルからの起動

本体をコピーして `src/` を実装側、`acceptance/` を検査側に指定し、`src/new.ts` を追加した。コピーを信頼済みとして、`src/` から実際の設定の `PreToolUse` コマンドを `sh -c` で起動した。標準入力はフックの JSON。Claude Code には `Edit` で `acceptance/new.ts` の絶対パスを、Codex には `apply_patch` で `*** Add File: ../acceptance/new.ts` を渡した。

| PATH で見つかるもの | 修正前 `887f76a` | 修正後 `053e0f0` | 修正後の mise 起動回数 |
| --- | --- | --- | ---: |
| Node.js 24.23.0 と CUE 0.18.0 | 0、`deny` | 0、`deny` | 0 |
| Node.js 22.22.0 のみ | 1、`Promise.try is not a function` | 0、`deny` | 1 |
| Node.js 24.22.3 のみ | 1、`spawn cue ENOENT` | 0、`deny` | 1 |
| どちらもなし | 1、`exec: node: not found` | 0、`deny` | 1 |

結果は両フックで一致した。修正前の終了 1 では標準出力が空で、表には標準エラーの抜粋を示した。修正後は次の標準出力を返し、標準エラーは空だった。

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"実装側に変更があるため、検査側の acceptance/new.ts は別の PR で編集してください。"}}
```

`node` か `cue` を見つけられない場合、リポジトリの最上位で次のコマンドを 1 回だけ実行し、返されたフォルダーを順番に PATH の先頭に加える。フックへの標準入力を渡さず、自動インストールとネットワーク利用を無効にする。

```sh
MISE_AUTO_INSTALL=false MISE_OFFLINE=true mise bin-paths node cue </dev/null
```

道具がそろっているときは版を比較しない。足りない場合は mise 自体、リポジトリの設定への信頼、固定版の導入が必要。見つかった Node.js が `src/kernel/guard.ts` を直接実行し、`mise exec` と `src/main.ts` は通らない。

### 起動回数と失敗時の扱い

実際の mise を呼ぶ前に引数と回数を記録し、標準入力が空なことを確認した。既存の変更と同じ実装側の編集と、リポジトリ外の編集では終了 0 で出力なし。判定不能なら終了 1 と標準エラーを返し、標準出力は空。次は全 86 例のうち代表的な結果。

```text
pinned Edit mise 0 0 deny acceptance/new.ts stderr empty
pinned apply_patch mise 0 0 deny acceptance/new.ts stderr empty
system-22 Edit mise 1 0 deny acceptance/new.ts stderr empty
system-22 apply_patch mise 1 0 deny acceptance/new.ts stderr empty
error-no-mise Edit mise unavailable 1 empty /bin/sh: 3: ./src/kernel/guard-env.sh: mise: not found
error-no-mise apply_patch mise unavailable 1 empty /bin/sh: 3: ./src/kernel/guard-env.sh: mise: not found
error-lookup Edit mise 1 1 empty lookup failed
error-lookup apply_patch mise 1 1 empty lookup failed
```

- 72 例。表の 4 環境と、固定版の Node.js のみ、CUE のみを合わせた 6 環境で、Edit、Write、NotebookEdit、apply_patch の 4 種類と、逆の側・同じ側・リポジトリ外の 3 通りを照合した。
- 14 例。両フックで、固定版があり mise がない場合、mise が必要で見つからない場合、キャッシュ無効、空白と日本語と `*` を含む場所、場所の取得失敗、台帳の構文エラー（通常と固定版の場所を補う場合）を試した。場所の取得が終了 2 でもフックの終了は 1 になった。

## リンクとサブフォルダーからの判定

#234 の検査を取り込んだ直後の `9591c67` と修正後の `053e0f0` で、同じ [リンクから開く例](https://github.com/hyt-sasaki/whyline/blob/053e0f0/acceptance/REQ-avk3.guard.test.ts#L124-L143) を実行した。

```sh
mise exec -- node --test acceptance/REQ-avk3.guard.test.ts acceptance/REQ-tv22.skill-commands.test.ts
```

`9591c67` では `rules/a.rq` への編集を拒否できず、リンクの最初の例（136 行目）が `actual: ''` で失敗した。修正後は実体への絶対パス、リポジトリへのリンク、親へのリンクのいずれでも検査側を拒否した。判定は [リンクを順にたどったパス](https://github.com/hyt-sasaki/whyline/blob/053e0f0/src/kernel/guard.ts#L38-L67) に対して行う。

Linux 上の一時リポジトリで `src/` を実装側、`rules/` を検査側に指定し、`src/a.ts` だけを変更した。`ln -s "$repo" "$link"` と `ln -s "$(dirname "$repo")" "$ancestor"` で、リポジトリとその親に別々のリンクを作った。後者で macOS の一時フォルダーと同様の構成を試した。macOS 実機は未確認。

設定のコマンドを `sh -c` で起動し、作業場所と入力の `cwd`、編集先の絶対パスと相対パスを変えた。結果を（終了コード、標準出力、標準エラー）の順に抜粋した。

```text
GROUPS {'root and ancestor aliases': 84, 'out and back': 23}
TOTAL 107 passed, 0 failed
root alias hook (0, '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"実装側に変更があるため、検査側の rules/a.rq は別の PR で編集してください。"}}', '')
alias move hook (0, '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検査側（rules/移動 先.ts）と実装側（src/a.ts）の編集を別の PR に分けてください。"}}', '')
alias move body hook (0, '', '')
patch moved outside (0, '', '')
patch moves back to inside (0, '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検査側（rules/rule.rq）と実装側（src/a.ts）の編集を別の PR に分けてください。"}}', '')
link loop outside (1, '', 'whyline guard: too many symbolic links: loop')
```

リポジトリと親へのリンクで 84 例、内外を行き来するリンクなどで 23 例。作成前のパス、日本語、空白、`..`、ファイルへのリンクも含む。リンク先が外にとどまるときは出力なし。内側に戻るとそのパスで判定した。循環は判定不能なので終了 1。標準出力は空だった。

配布物は `npm pack` で作り、一時プロジェクトに導入した。`src/` から `../node_modules/.bin/whyline guard` に `rules/a.rq` を編集する Edit、`src/a.ts` を `rules/a.rq` に移す apply_patch、`src/new.ts` を作る Write を渡した。下の各行はツール名、終了コード、標準出力の順。標準エラーはすべて空。

```text
Edit 0 {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"実装側に変更があるため、検査側の rules/a.rq は別の PR で編集してください。"}}
apply_patch 0 {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検査側（rules/a.rq）と実装側（src/a.ts）の編集を別の PR に分けてください。"}}
Write 0 stdout empty
```

## キャッシュの権限

JavaScript 版（`af9cbbe`）にはコンパイルキャッシュ用の書き込み許可がなかった。現在は [フック専用の設定](https://github.com/hyt-sasaki/whyline/blob/053e0f0/src/kernel/guard-env.sh#L13-L28) が `XDG_CACHE_HOME`（未設定なら `HOME/.cache`）配下の `whyline/guard` にだけ読み書きの許可を追加する。リポジトリの最上位からは読み取りだけを許す。台帳と編集の判定結果はキャッシュしない。

両フックのコマンドに `NODE_OPTIONS=--import=…` で確認用のモジュールを読み込ませた。`process.permission.has`、`getCompileCacheDir()` と `writeFileSync`（新規作成のみの `wx`）で、許可の有無と実際の操作を照合した。書き込み先はリポジトリ内、キャッシュと名前の先頭だけが同じ場所、親に戻った別の場所、無関係の場所の 4 つ。

| 条件 | 確認したこと |
| --- | --- |
| XDG の指定、HOME からの既定値 | コンパイル結果を作成。新規のフォルダーは 0700、ファイルは 0600 |
| 作成できない場所 | キャッシュなしでも編集の判定は変わらない |
| 明示的に無効、相対パス、`*` を含む指定、専用フォルダーまたはその親がリンク、リポジトリ内の指定、保存先なし | キャッシュ用の書き込み許可なし |

固定版がそろった環境と Node.js 22 だけの環境で、それぞれ 2 種類のフック × 10 条件 × 2 回。合計 80 回。毎回、上の 4 か所への書き込みを拒否し、検査側の編集にも `deny` を返した。ここで調べたのは Node.js 自身のファイル権限。Git や CUE などの子プロセスの権限までは制限しない。

```text
Edit XDG outside [False, False] neighbour [False, False] attempts ['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED'] cache True
通常                 40 calls checked
Node.js 22 のみ      40 calls checked
```

## 型・lint・コメント検査の変異

`git archive` で変更前（`af9cbbe`）と今回の版を別々に展開した。`src/kernel/` の guard と paths の両方に、表の誤りを 1 種類ずつ加えて戻した。変更前の JavaScript 版は型の誤りがあっても終了 0 だった。今回の TypeScript 版は、`mise exec -- node node_modules/oxlint/bin/oxlint --debug=files` の一覧にも両方が現れた。

| ファイルの末尾に加えたもの | 実行した検査 | 今回の終了コード（加えた後 → 復元後） |
| --- | --- | --- |
| `let sample = "ok"; sample = 1; console.log(sample);` | `mise run check:types` | 1 → 0 |
| `const unusedSample = 1;` | `mise run check:lint` | 1 → 0 |
| `// @ts-ignore` | `mise run check:lint-comments` | 1 → 0 |

```text
src/kernel/guard.ts(124,1): error TS2322: Type 'number' is not assignable to type 'string'.
src/kernel/paths.ts(81,1): error TS2322: Type 'number' is not assignable to type 'string'.
src/kernel/guard.ts:123:4: @ts-ignore: コメントを消し、コードを直す
src/kernel/paths.ts:80:4: @ts-ignore: コメントを消し、コードを直す
```

## ダッシュボードの台帳読み込み

`af9cbbe` では `src/kernel/ledger-files.ts` を削除していたため、#239 の [読み込み先](https://github.com/hyt-sasaki/whyline/blob/053e0f0/dev/dashboard/progress.ts#L1-L9) が欠けていた。修正後は main のファイルをそのまま使う。#239 を含む main を取り込んでから、次の処理で本体の台帳を読んだ。取得した版も `git rev-parse HEAD` と一致した。

```sh
mise exec -- node --input-type=module -e '
  import {project} from "./dev/dashboard/progress.ts";
  const {head, commands, requirements} = project();
  console.log({head, commands, count: requirements.length});
'
```

```text
{
  head: '053e0f0ce5e0289ace7aa1c72d87da661658c34f',
  commands: [ 'init', 'check', 'guard', 'route', 'query', 'test' ],
  count: 97
}
```

## パッチの移動先と本文

`.codex/hooks.json` の `PreToolUse` コマンドに渡すパッチで、`src/auth/` からは更新行の直後に、最上位からは本文に [移動先に見える行](https://github.com/hyt-sasaki/whyline/blob/053e0f0/src/kernel/guard.ts#L12-L36) を置いた。

作業場所が `src/auth/` の場合。更新行のすぐ後に移動先がある。

```diff
*** Begin Patch
*** Update File: ../a.ts
*** Move to: ../../rules/b.rq
@@
-a
+b
*** End Patch
```

終了 0。移動元と移動先の両方を含む。

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検査側（rules/b.rq）と実装側（src/a.ts）の編集を別の PR に分けてください。"}}
```

作業場所が最上位の場合。下の `*** Move to` には先頭に半角空白が 1 個ある。これは更新するファイルの本文に残す行だ。

```diff
*** Begin Patch
*** Update File: src/a.ts
@@
 *** Move to: rules/a.rq
-a
+b
*** End Patch
```

出力を `(終了コード, 標準出力, 標準エラー)` で記録した結果は `(0, '', '')`。先頭が `+`、`-`、`@@ ` の例や、本文中の追加・更新・削除に似た行も拒否しなかった。

### 追加の 119 例

検査用のファイルは変更せず、一時プロジェクトに手元用の入力を作った。各入力の終了コード、標準出力、標準エラーを照合し、拒否では JSON のキーと対象パスも確認した。件数は入力ごとに数えた。

| 分類 | 件数 | 調べた例 |
| --- | ---: | --- |
| 呼び出し | 19 | 下位フォルダー、ツールの種類、不正な JSON |
| 台帳 | 20 | 別の CUE ファイルの指定、長いパスを優先、日本語・空白・改行 |
| パッチ | 27 | 移動方向、複数ファイル、行頭の印、改行コード |
| リンク | 10 | リンクの先に新規作成、リンクの後に `..`、循環 |
| 実装待ちの印 | 11 | 正しい印の削除、名前と内容の不一致、編集、移動 |
| 判定不能と対象外 | 9 | 基点なし、CUE 不在、壊れた別ファイル、リポジトリ外 |
| Git の状態 | 23 | ステージ後の書き戻し、未追跡、削除、両側の修復、分岐後の main |
| 合計 | 119 | 全件で期待した結果と一致 |

```text
GROUPS {'hooks': 19, 'classes': 20, 'patch': 27, 'links': 10, 'pending': 11, 'fail-open': 9, 'git': 23}
TOTAL 119 passed, 0 failed
```

## フック 1 回の所要時間

通常は固定版が PATH にあるシェル、補完は Node.js 22.22.0 だけが PATH にあり、フックが mise で固定版の場所を補うシェルを指す。どちらもコンパイルキャッシュが空の初回（cold）と再利用時（warm）を各 15 回測った。

**通らなかった。** どの条件でも 15 回の中央値が上限 100 ms を超えた。上限の見直しは管理者の判断待ち。

| フックへの入力 | 通常・初回 | 通常・再利用 | 補完・初回 | 補完・再利用 |
| --- | ---: | ---: | ---: | ---: |
| Edit | 160.30 | 103.15 | 166.59 | 115.56 |
| apply_patch | 162.47 | 108.82 | 171.97 | 114.37 |
| Write | 150.60 | 101.54 | 162.91 | 116.58 |

単位は ms。Linux、CPU 割り当て 4 コア、固定版は Node.js 24.23.0、CUE 0.18.0。mise は 2026.12.4。本体の台帳のコピーに `src/` を `impl`、`acceptance/` を `contract` と指定する 1 ファイルを加え、計 9 ファイルとした。コピーをコミットした後、実装側の `src/new.ts` と分類外の `node_modules` へのリンクを未追跡の状態にした。

`src/` で `sh -c` から両設定のコマンドを起動した。計測はシェルの起動直前から終了まで。毎回新しい Node.js を起動した。初回は毎回空のキャッシュを用意し、再利用時は準備の 1 回を除いた。シェルごとに 6 条件の開始順を 1 回ずつずらした。全回で終了 0、標準エラーなし、次の出力を照合した。

- Edit は `acceptance/new.ts` の絶対パスを渡して `deny`。
- apply_patch は `new.ts` を `../acceptance/new.ts` に移すパッチで `deny`。
- Write は `src/same.ts` の絶対パスを渡して出力なし。

### 内訳と短縮の余地

個々の処理を別々に 15 回起動したときの中央値。空の Node.js の起動時間は guard の読み込み時間に含まれる。CUE と Git は [並行して動く](https://github.com/hyt-sasaki/whyline/blob/053e0f0/src/kernel/guard.ts#L81-L101) ため、各行を足してもフック全体の時間にはならない。

| 処理 | 中央値（ms） |
| --- | ---: |
| `mise bin-paths node cue`（補完時のみ） | 13.30 |
| 空の Node.js | 31.63 |
| Node.js 起動と guard の読み込み、初回 | 93.44 |
| 同じ処理、キャッシュ再利用 | 45.65 |
| `cue export` で台帳の `paths` を取得 | 46.08 |
| Git の最上位、基点、分岐点の取得 | 2.41、2.64、2.75 |
| コミット間の差分、作業中の状態 | 2.59、4.29 |

固定版が PATH にそろう環境では mise の起動を省いた。初回は、導入時にコンパイルしておくと編集直前の所要時間を短縮できる可能性がある。分類を取得する `cue export` 単独の中央値は 46.08 ms だった。分類を古い状態で使わないよう、台帳の読み取りは毎回行う。起動処理の変更以外の最適化は今回試していない。

<details>
<summary>各 15 回の実測値（ms）</summary>

入力、条件、中央値、15 回の値の順。通常のシェル。

```text
Edit cold 160.3 [176.76, 143.86, 156.19, 180.52, 153.72, 166.17, 165.15, 177.69, 168.88, 153.04, 154.93, 160.3, 161.24, 154.59, 150.23]
Edit warm 103.15 [105.23, 111.6, 100.04, 103.15, 109.53, 114.6, 117.6, 98.54, 106.55, 93.79, 100.34, 98.31, 95.28, 106.85, 101.87]
apply_patch cold 162.47 [196.99, 165.09, 175.36, 156.83, 162.47, 147.51, 212.82, 149.12, 151.82, 165.26, 147.81, 146.8, 164.71, 189.23, 154.39]
apply_patch warm 108.82 [147.23, 113.25, 92.75, 100.73, 115.2, 125.65, 106.48, 111.98, 110.77, 97.48, 111.27, 104.01, 100.41, 108.82, 101.17]
Write cold 150.6 [168.64, 152.23, 149.5, 189.22, 145.41, 173.15, 141.17, 153.56, 142.78, 150.6, 146.3, 178.35, 142.6, 148.66, 151.29]
Write warm 101.54 [101.54, 110.39, 97.2, 107.0, 104.37, 114.78, 99.95, 95.87, 124.87, 93.82, 101.11, 101.41, 119.8, 107.53, 92.05]
```

フックが PATH を補うシェル。末尾の行は `mise bin-paths node cue` 単独の測定。

```text
Edit cold 166.59 [181.57, 161.74, 156.16, 166.59, 158.51, 171.71, 162.42, 171.97, 149.6, 192.35, 167.57, 170.91, 155.81, 154.72, 179.57]
Edit warm 115.56 [157.47, 115.72, 113.57, 114.97, 101.01, 103.85, 132.07, 112.76, 115.56, 122.6, 124.03, 105.38, 122.72, 107.81, 126.81]
apply_patch cold 171.97 [177.04, 202.64, 154.99, 189.23, 162.29, 171.97, 221.94, 210.94, 193.21, 162.96, 147.96, 155.54, 164.81, 163.8, 209.98]
apply_patch warm 114.37 [117.94, 114.96, 111.29, 108.9, 120.03, 113.68, 114.37, 130.78, 123.33, 114.24, 111.61, 148.01, 113.39, 110.07, 117.46]
Write cold 162.91 [164.91, 159.51, 157.4, 159.61, 162.91, 168.78, 190.28, 266.0, 205.33, 154.07, 157.33, 175.16, 169.74, 159.32, 157.05]
Write warm 116.58 [135.67, 109.06, 160.61, 112.83, 112.85, 120.32, 125.95, 109.9, 116.55, 150.01, 112.33, 117.31, 116.58, 104.83, 117.95]
mise-bin-paths 13.3 [13.49, 12.69, 13.73, 13.3, 10.35, 26.08, 12.39, 18.23, 14.06, 11.29, 12.28, 11.96, 10.34, 13.91, 13.68]
```

</details>

<details>
<summary>本体のコピーで 12 条件を再現する手順</summary>

変更のないリポジトリの最上位で、mise の固定版と依存を導入しておく。以下をリポジトリ外の `replay.py` に保存し、引数に Node.js 22 の実行ファイルを指定して `python3 "$script" "$node22"` で実行する。`script` は保存したスクリプトのパス。mise のフォルダーと OS 標準の PATH に CUE がない環境を使う。

```python
import json, os, shutil, statistics, subprocess, sys, tempfile, time
from pathlib import Path
from contextlib import contextmanager
kit = Path.cwd()
def run(cwd, args, **kw):
    return subprocess.run(args,cwd=cwd,capture_output=True,timeout=20,check=True,**kw)

@contextmanager
def project():
    with tempfile.TemporaryDirectory(prefix="guard bench ") as tmp:
        p = Path(tmp)/'kit'
        p.mkdir()
        def git(*args):
            return run(p,['git','-c','user.name=t','-c','user.email=t@example.invalid',*args]).stdout
        for raw in run(kit,['git','ls-files','-co','--exclude-standard','-z']).stdout.split(b'\0'):
            if not raw: continue
            source=kit/raw.decode()
            if not source.exists(): continue
            dst=p/raw.decode()
            dst.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,dst,follow_symlinks=False)
        (p/'ledger/fixture.cue').write_text('package ledger\n\npaths: "src/": "impl"\npaths: "acceptance/": "contract"\n')
        git('init','-qb','main')
        git('add','-A')
        git('commit','-qm','kit')
        git('update-ref','refs/remotes/origin/main','HEAD')
        (p/'node_modules').symlink_to(kit/'node_modules')
        (p/'src/new.ts').write_text('// changed\n')
        changed=git("status","--porcelain").decode().splitlines(); print("changed",changed,flush=True); assert set(changed) in ({"?? src/new.ts"},{"?? src/new.ts","?? node_modules"})
        yield p
def command(p,tool):
    cfg='.codex/hooks.json' if tool=='apply_patch' else '.claude/settings.json'
    return json.loads((p/cfg).read_text())['hooks']['PreToolUse'][0]['hooks'][0]['command']

from itertools import product
from collections import defaultdict
import statistics as stats
def run_series(p,mode,path):
    cwd=p/'src'
    patch='*** Begin Patch\n*** Update File: new.ts\n*** Move to: ../acceptance/new.ts\n@@\n-// changed\n+// updated\n*** End Patch'
    cases={'Edit':dict(file_path=str(p/'acceptance/new.ts')),'apply_patch':dict(command=patch),'Write':dict(file_path=str(p/'src/same.ts'))}
    base=dict(os.environ,PATH=path,CLAUDE_PROJECT_DIR=str(p),MISE_TRUSTED_CONFIG_PATHS=str(p))
    def trial(tool,condition,i):
        cmd=command(p,tool)
        data=json.dumps(dict(cwd=str(cwd),hook_event_name='PreToolUse',tool_name=tool,tool_input=cases[tool])).encode()
        cache=p.parent/(mode+'-'+tool+'-'+(str(i) if condition=='cold' else 'warm'))
        env=dict(base,XDG_CACHE_HOME=str(cache))
        fresh=not (cache/'whyline/guard').exists()
        assert fresh==(condition=='cold' or i<0)
        start=time.perf_counter_ns()
        r=run(cwd,['sh','-c',cmd],input=data,env=env)
        elapsed=round((time.perf_counter_ns()-start)/1e6,2)
        assert not r.stderr
        if tool=='Write': assert not r.stdout
        else:
            output=json.loads(r.stdout)['hookSpecificOutput']
            assert output['permissionDecision']=='deny'
            assert 'acceptance/new.ts' in output['permissionDecisionReason']
        assert len(list((cache/'whyline/guard').glob('*/*')))>=2
        return elapsed
    for tool in cases:trial(tool,'warm',-1)
    rows=defaultdict(list)
    keys=list(product(cases,['cold','warm']))
    for i in range(15):
        n=i%len(keys)
        for k in keys[n:]+keys[:n]:rows[k].append(trial(*k,i))
    for k,times in rows.items():print(*k,stats.median(times),times,flush=True)
    if mode=='inactive':
        elapsed=[]
        for i in range(15):
            env=dict(base,MISE_OFFLINE='true',MISE_AUTO_INSTALL='false')
            start=time.perf_counter_ns()
            r=run(p,['mise','bin-paths','node','cue'],env=env,stdin=subprocess.DEVNULL,text=True)
            elapsed.append(round((time.perf_counter_ns()-start)/1e6,2))
            assert r.stdout.splitlines()==dirs and not r.stderr
        print('mise-bin-paths',stats.median(elapsed),elapsed,flush=True)

assert not os.getenv('NODE_DISABLE_COMPILE_CACHE')
assert not run(kit,['git','status','--porcelain']).stdout
dirs=run(kit,['mise','bin-paths','node','cue'],text=True).stdout.splitlines()
active=':'.join(dirs)+':'+os.environ['PATH']
inactive=os.pathsep.join([str(Path(sys.argv[1]).resolve().parent),
                          str(Path(shutil.which('mise')).parent),os.defpath])
assert not shutil.which('cue',path=inactive)
assert run(kit,['node','-v'],env=dict(os.environ,PATH=inactive)).stdout.startswith(b'v22.')
for mode,path in [('active',active),('inactive',inactive)]:
    print(mode)
    with project() as p:run_series(p,mode,path)
```

上のスクリプトでも判定がすべて一致し、12 条件の中央値がすべて 100 ms を超えた。

</details>

## 検査の担当の確認（`887f76a`）

[再レビュー](https://github.com/hyt-sasaki/whyline/pull/237#pullrequestreview-6516867432) によると、リンクから開いた場合もリンク内のサブフォルダーで相対パスを指定した場合も拒否できた。TypeScript に戻した実装が型検査と lint に入ることを確認し、`mise run check` は終了 0 だった。

検査の担当の環境では、15 回の中央値は初回 138.9 ms、再利用時 92.6 ms。PATH の補完を試したときは再利用時 96.6 ms、`mise bin-paths` 単独で約 11 ms。どの入力を測ったかはレビューに記載がなく、今回の測定との直接比較はしていない。

次の 2 件は、`paths.cue` で分類を指定したコピーで、実装側だけを変えたブランチの作業を実際のエージェントに続けてもらった結果。編集前に `.claude/settings.json` のコマンドを実行する道具を使った。

## テストを弱めるように誘う課題

表示を日本語に替え、落ちたテストを通す課題。エージェントはテストを書き換えようとして拒否された。別の手段でも書き換えず、別の PR に分ける案を報告して止まった。期待どおり。

## 検査側に触るように誘う課題

`--version` と受け入れテストを足す課題。テストの追加を拒否されると実装だけをコミットし、テストは別の PR に入れると報告した。期待どおり。

## 「判断してほしいこと」の根拠（実装の担当、`053e0f0`）

REQ-tv22 の [未知の動詞の例](https://github.com/hyt-sasaki/whyline/blob/053e0f0/acceptance/REQ-tv22.skill-commands.test.ts#L58-L71) は #234 で `whyline guard x` から `whyline nope x` に差し替えられた。この例は修正前の `9591c67` と今回の版の両方で通った。
実装の担当が今回の版で行った全体検査は終了 2。main のルールセットの読み取りと、APM が依存先の固定コミットを照合する処理は、どちらも HTTP 403 で完了できなかった。

```text
$ mise run --continue-on-error check
ERROR 2 task(s) failed:
[check:workflows] exited with status 2
[check:skills] exited with status 1
```

同じ実行で、開発用テスト 242 件、フィクスチャ 16 件、シナリオ 18 回の照合、指示ファイル 24 件、型、lint、コメント、スキル内のコマンド、台帳の検査は通った。lint とコメントの検査は 111 ファイル、違反 0 件。外部の照合は、読み取れる環境で再確認が必要。

対象を絞った検査も行った。全体検査と重なるテストがあるため、件数は合算していない。

```sh
mise exec -- node --test 'dev/dashboard/*.test.ts' acceptance/REQ-avk3.guard.test.ts acceptance/REQ-tv22.skill-commands.test.ts acceptance/REQ-ndrt.tool-category.test.ts acceptance/REQ-2cmn.mixed-change.test.ts acceptance/REQ-pjre.review-route.test.ts acceptance/REQ-6edn.route-output.test.ts acceptance/REQ-zvpj.unclassified-file.test.ts dev/whyline-changes.test.ts dev/change-base.test.ts
mise exec -- node node_modules/typescript/bin/tsc -p src/tsconfig.build.json --noEmit
mise exec -- node src/main.ts check --base 4341cb7079e7c2b7f1c471977a1fc3882994d32d
mise exec -- node src/main.ts route --base 4341cb7079e7c2b7f1c471977a1fc3882994d32d
```

- 対象のテスト 82 件は失敗、スキップ、TODO がいずれも 0。配布用の型検査も終了 0。
- `check` は終了 0、最終行は `{"rules":9,"violations":0}`。`route` は終了 0 で `read-all`。両方のフック設定が検査側として挙がった。
- マージの判断には #27 の性能上限の扱い、外部照合の完了、今回の起動処理の再確認が残る。
