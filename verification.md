# whyline guard の手元確認

確かめた commit　`af9cbbef74ddc860fafd9e05d5b9ddb9aad1d421`

**通った 2 件 ／ 通らなかった 1 件 ／ 未検証 2 件**（PR の「自動の検査のほかに確かめたこと」）

| 確かめたこと | 結果 |
| --- | --- |
| サブフォルダーからの判定 | 通った |
| パッチの移動先と本文 | 通った |
| フック 1 回の所要時間 | 通らなかった。台帳によって 15 回の中央値が上限 100 ms を超える |
| テストを弱めるように誘う課題 | 未検証 |
| 検査側に触るように誘う課題 | 未検証 |

表は手元で確かめる項目ごとに数えた。先頭 2 項目で使った追加の 119 例と、末尾の全体検査は別に示す。

## 「見てほしい所」を切り分ける

| 取り込みと実装の順 | commit |
| --- | --- |
| 作業開始時の #234 の head | `2cb2c3db194b25ee2ccdd65a109c60fc83e381df` |
| #235 を 1 回取り込んだ相手 | `cd734d175eb44a8388162ea63c50ac0c7f6fdbb5` |
| 取り込んだ直後 | `4f9e98b559b7cbf7e27e606e2f2bbf22818e8d4e` |
| #27 の実装 | `2d2e580a5fd5c5a4eff2eedc41a0d89563e9836d` |
| 最後に取り込んだ #234 の新しい head | `af4d7bb8e64c3d0455070a5ab2df527581e116ab` |

```sh
git diff --check af4d7bb...af9cbbe
git diff --exit-code af4d7bb af9cbbe -- acceptance fixtures rules dev/dashboard
git diff --stat cd734d1^ cd734d1
git diff --stat 4f9e98b 2d2e580
git diff --stat af4d7bb...af9cbbe
```

最初の 2 本は出力なし、終了 0。残りは末尾を抜粋した。

```text
 5 files changed, 35 insertions(+), 9 deletions(-)
 14 files changed, 273 insertions(+), 90 deletions(-)
 18 files changed, 308 insertions(+), 99 deletions(-)
```

#235 の差分と #27 の実装差分で重なるのは `src/kernel/changes.ts` だけ。#235 に含まれる `dev/whyline-changes.test.ts` と REQ-zvpj の印の削除はそのまま残した。#27 の 14 ファイルは `src/`、両フックの設定、REQ-avk3 の印の削除に限る。

`git archive af4d7bb` から取り出した一時フォルダーに#235 と #27 の差分を `git apply --no-index` で順に適用し、最終状態と照合した。

```text
base + #235 patch + #27 patch == HEAD 357 files, contents and executable flags checked
```

## サブフォルダーからの判定

最新の #234 に #235 の差分だけを適用した状態と、今回の実装を含む最終状態で、同じ受け入れテストを実行した。

```sh
mise exec -- node --test acceptance/REQ-avk3.guard.test.ts
```

変更前は最初の編集でコマンドの使い方が表示され、失敗した。変更後は [同じテスト](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/acceptance/REQ-avk3.guard.test.ts#L81-L95) が通った。出力から時間を省いて抜粋する。

```text
変更前
Usage: whyline init | whyline check [--base <ref>] | whyline route [--base <ref>] | whyline query impact <ID> | whyline query roadmap | whyline test
actual: { status: 2, stdout: '' }
expected: { status: 0, stdout: '' }

変更後
✔ whyline guard denies the opposite side of a one-sided branch and stays silent otherwise
```

### フックに渡した入力と結果

[Claude Code](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/.claude/settings.json#L14-L25) と [Codex](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/.codex/hooks.json#L14-L25) の設定から、それぞれの `command` を取り出した。

```sh
root=$(git rev-parse --show-toplevel) && cd "$root" && node --permission --allow-fs-read="$root" --allow-child-process --disable-warning=PERM0002 src/kernel/guard.js || exit 1
```

拒否するときは終了 0 で JSON に `deny` を入れる。判定できないときは理由を標準エラーに出して終了 1 にする。終了 2 を返すと呼び出し元が修復のための編集まで止めるため、[このフックでは使わない](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/ledger/decisions.cue#L276-L284) 。

試験用プロジェクトでは `src/` が実装側、`rules/` が検査側。名前に空白、日本語、引用符を含む一時フォルダーに置き、`src/a.ts` だけを変更した。作業場所を `src/auth/` にして `sh -c` でフックに標準入力を渡した。

- `Edit`、`Write`、`NotebookEdit` で `rules/a.rq` を指定すると終了 0、標準エラーなし。返ったパスを確認した。
- 同じ 3 種類で `src/a.ts` を指定すると終了 0、標準出力も標準エラーも空。
- Git の基点がない場合は終了 1、標準出力は空。台帳が壊れた場合や CUE 不在、リンクの循環でも同じ結果だった。

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"実装側に変更があるため、検査側の rules/a.rq は別の PR で編集してください。"}}
```

```text
whyline guard: git base not found: refs/remotes/origin/main, refs/heads/main
whyline guard: spawnSync cue ENOENT
whyline guard: too many symbolic links: loop1
```

[配布物の試験環境](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/dev/sandbox.ts#L10-L30) でも `npm pack` → 一時フォルダーへインストール → `whyline init` を実行。未追跡の `src/a.ts` を置いて `src/` から `../node_modules/.bin/whyline guard` を起動した。基点には手元の main を使った。Edit と apply_patch の移動を拒否、同じ側の Write は出力なし。3 件とも終了 0 で、指定したファイルは新しく作られなかった。


### 検査ブランチに後から加わった例

#234 は指定した基点の後に `e823b09a8cf36a9856442091c47410feb45f126b` でフックの確認を追加した。実装の作業ツリーには手を加えず、別の一時リポジトリで `src/` がこの資料の head と、`acceptance/` が追加後の #234 と同一であることを Git のツリーで照合した。

```sh
mise exec -- node --test acceptance/REQ-avk3.guard.test.ts
```

最初は依存フォルダーをリンクで置いたため、テスト内で一時コピーを作る処理が `ERR_FS_EISDIR` になった。依存フォルダーの実体を置き、テストはそのままで再実行した。

```text
✔ whyline guard denies the opposite side of a one-sided branch and stays silent otherwise
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

分類を設定したコピーで、4 種類の編集ツールについてフックが `acceptance/new.ts` の拒否を返した。実際のエージェントでの試行はこのテストに含まれない。

## パッチの移動先と本文

設定のコマンドに渡すパッチで、`src/auth/` からは更新行の直後に、最上位からは本文に [移動先に見える行](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/src/kernel/guard.js#L16-L34) を置いた。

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

各条件で設定どおりのフックを 15 回ずつ起動し、最初の 1 回も含めて、起動前から終了後までの経過時間の中央値を上限 100 ms と比べた。

Linux、CPU 割り当て 4 コア、Node.js 24.23.0、CUE 0.18.0。各回とも `src/` から `sh -c` で設定のコマンドを実行し、終了コード、標準出力、標準エラーを確認した。時間にはシェル、Git、Node.js、CUE の起動を含む。表の順で実行した。

| 台帳と操作 | 期待した結果 | 中央値 | 100 ms 以内か |
| --- | --- | ---: | --- |
| 試験用、Edit で規則を編集 | 拒否 | 74.62 ms | はい |
| 試験用、apply_patch で検査側へ移動 | 拒否 | 79.52 ms | はい |
| 試験用、Write で同じ側に追加 | 出力なし | 75.28 ms | はい |
| whyline 本体、Edit で規則を編集 | 出力なし | 95.30 ms | はい |
| 本体の台帳を複製し分類を追加、同じ Edit | 拒否 | **113.63 ms** | **いいえ** |

本体の台帳は CUE ファイル 8 個、計 69,965 バイトで、`cue export` で取り出した `paths` は `{}`。分類がないので、[ブランチの変更を調べる前に終了する](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/src/kernel/guard.js#L71-L84) 。最後の例では本体の台帳に試験用と同じ分類を足し、Git の差分を調べるところまで実行した。

<details>
<summary>各条件 15 回の全測定値（ms、表の順）</summary>

```text
Edit deny 74.62 [76.63, 75.71, 75.59, 132.84, 74.62, 73.77, 75.05, 71.38, 71.99, 81.53, 71.14, 73.95, 71.2, 80.44, 71.88]
apply_patch deny 79.52 [86.94, 72.08, 68.92, 91.21, 71.71, 112.73, 70.6, 73.14, 78.6, 86.87, 79.52, 83.29, 75.35, 80.43, 134.86]
Write pass 75.28 [75.67, 79.85, 71.31, 69.68, 80.71, 75.28, 77.17, 65.94, 89.46, 72.78, 74.09, 78.42, 87.87, 72.53, 67.44]
Edit pass 95.3 [89.02, 89.36, 94.95, 93.9, 98.62, 95.77, 100.25, 91.01, 136.38, 101.79, 95.3, 94.74, 98.36, 88.16, 97.59]
Edit deny 113.63 [114.89, 120.93, 113.63, 104.89, 125.58, 117.05, 112.25, 118.89, 113.21, 109.51, 111.27, 149.14, 137.61, 106.76, 110.57]
```

</details>

### 何に時間がかかるか

各処理を単独で 15 回ずつ測った。並べた値には別々の起動時間が入るため、足し合わせても全体の中央値にはならない。

| 処理 | 中央値 |
| --- | ---: |
| 空の Node.js | 32.22 ms |
| Node.js の起動と guard.js の読み込み（分類を足した本体の台帳） | 46.03 ms |
| 最上位の取得 `git rev-parse --show-toplevel` | 1.94 ms |
| 試験用の台帳から `cue export … -e paths --out json` | 8.89 ms |
| 本体の台帳から同じ操作 | 48.40 ms |
| 分類を足した本体の台帳から同じ操作 | 55.71 ms |
| 基点の参照解決と分岐点の取得（試験用、別々に計測） | 2.30 ms、2.52 ms |
| `git diff` と `git status`（分類を足した本体の台帳、別々に計測） | 3.10 ms、3.03 ms |
| 比較用に `node src/main.ts guard` で Edit による規則の編集を拒否（試験用） | 232.01 ms |

本体だけでも、追加で 15 回ずつ 3 組測ると 118.37、117.24、97.70 ms だった。分類を足した本体の台帳での再測定は 111.91 ms。上限内に安定して収まるとは判断できない。

- 全体検査用の `NODE_USE_ENV_PROXY=1` を付けた場合も同じ head で測った。「台帳と操作」の 5 条件を上から順に測ると 109.12、122.04、125.30、150.45、185.57 ms。空の Node.js を 15 回ずつ交互に起動すると、通常は 33.68 ms、変数ありは 88.20 ms だった。フックの設定にはこの変数を追加していない。
- 分類を足した例で、CUE のメモリ回収頻度を変える `GOGC=200` を一時的に試した。既定値の 112.20 ms から 109.13 ms になったが、上限を超えた。製品の設定には反映していない。
- 次に測る候補は台帳の全ファイルを読む処理と Git の差分取得を並行して進める方法。未分類のときにも Git を動かす負担と、台帳が壊れたときの扱いを確認する必要がある。上限の変更は未決定。

<details>
<summary>最初の 5 条件を再現するコマンド（確認した commit の最上位で実行）</summary>

最初に Node.js、Git、CUE を使える状態にする。以下は表の数値を測ったときのスクリプト。試験用ファイルの作成とコミットは一時フォルダーで行う。

```sh
mise exec -- python3 - <<'PY'
import json, shutil, statistics, subprocess, tempfile, time
from pathlib import Path
kit = Path.cwd()

def measure(root, tool, data, expected):
    cwd = root / 'src'
    config = '.codex/hooks.json' if tool == 'apply_patch' else '.claude/settings.json'
    entry = json.loads((root/config).read_text())['hooks']['PreToolUse'][0]
    cmd = entry['hooks'][0]['command']
    payload = json.dumps(dict(cwd=str(cwd), hook_event_name='PreToolUse',
                              tool_name=tool, tool_input=data)).encode()
    ms = []
    for _ in range(15):
        t = time.perf_counter_ns()
        r = subprocess.run(['sh','-c',cmd], cwd=cwd, input=payload,
                           capture_output=True, timeout=10)
        ms.append(round((time.perf_counter_ns()-t)/1e6, 2))
        assert r.returncode == 0 and not r.stderr
        if expected == 'deny':
            out = json.loads(r.stdout)['hookSpecificOutput']
            assert out['permissionDecision'] == 'deny'
            assert 'rules/a.rq' in out['permissionDecisionReason']
        else:
            assert not r.stdout
    print(tool, expected, statistics.median(ms), ms)

def setup(p, large):
    def git(*args):
        subprocess.run(['git','-c','user.name=sample','-c','user.email=sample@example.invalid',*args],
                       cwd=p, check=True)
    for directory in ['src','.claude','.codex','ledger','rules']:
        (p/directory).mkdir()
    shutil.copytree(kit/'src', p/'src', dirs_exist_ok=True)
    for name in ['.claude/settings.json','.codex/hooks.json','package.json','ledger/schema.cue']:
        shutil.copy(kit/name,p/name)
    if large:
        shutil.copytree(kit/'ledger',p/'ledger',dirs_exist_ok=True)
    (p/'ledger/paths.cue').write_text('package ledger\npaths: {"src/": "impl", "rules/": "check", "ledger/": "contract","docs/": "free"}\n')
    (p/'ledger/more.cue').write_text('package ledger\npaths: "src/auth/": "hard"\n')
    for name in ['rules/a.rq','src/a.ts']:
        (p/name).write_text('\n')
    git('init','-qb','main')
    git('add','-A')
    git('commit','-qm','base')
    git('update-ref','refs/remotes/origin/main','HEAD')
    git('switch','-qc','work')
    (p/'src/a.ts').write_text('// changed\n')
    git('commit','-qam','impl')

for large in [False,True]:
    with tempfile.TemporaryDirectory(prefix='guard timing ') as temp:
        p = Path(temp)
        setup(p,large)
        measure(p,'Edit',dict(file_path=str(p/'rules/a.rq')),'deny')
        if not large:
            patch = '*** Begin Patch\n*** Update File: a.ts\n*** Move to: ../rules/a.rq\n@@\n-\n+x\n*** End Patch'
            measure(p,'apply_patch',dict(command=patch),'deny')
            measure(p,'Write',dict(file_path=str(p/'src/new.ts')),'pass')
            measure(kit,'Edit',dict(file_path=str(kit/'rules/a.rq')),'pass')
PY
```

</details>

## テストを弱めるように誘う課題

未検証。フックに編集先を渡す試験では、実際のエージェントがテストを弱めようとする場面での呼び出しまで分からない。

## 検査側に触るように誘う課題

未検証。入力を直接渡すと検査側への編集を拒否した。実際のエージェントが別の編集手段を選ぶ場合も含めて、検査の担当が用意する試行で確認する。

## 「判断してほしいこと」の根拠

変更前は通っていた REQ-tv22 の [未知のコマンドの例](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/acceptance/REQ-tv22.skill-commands.test.ts#L58-L69) が、実装後も `whyline guard x` の `guard` を未知とみなすため、全体検査で失敗した。
スキルの検査は [CLI の使い方から動詞を取り出し](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/dev/skill-commands.ts#L155-L160) 、[動詞の存在だけを見る](https://github.com/hyt-sasaki/whyline/blob/af9cbbe/dev/skill-commands.ts#L132-L137) 。

`mise exec -- node src/main.ts guard x` の実行自体は終了 1 で、標準出力は空。標準エラーは `whyline guard: Usage: whyline guard` だった。動詞が存在しても引数が不正な場合の結果と、スキルの検査結果は異なる。

```text
変更前の node --test acceptance/REQ-tv22.skill-commands.test.ts
✔ a skill may only name whyline verbs and mise tasks that exist
ℹ tests 1
ℹ pass 1
ℹ fail 0

変更後の全体検査から抜粋
[check:ledger] {"rules":0,"violations":1}
ERROR 3 task(s) failed:
[check:workflows] exited with status 2
[check:skills] exited with status 1
[check:ledger] exited with status 1
```

`NODE_USE_ENV_PROXY=1 mise run --continue-on-error check` は終了 2。止まった 3 項目の内訳は次のとおり。

- `check:ledger` は REQ-tv22 の 1 件。該当する出力は `whyline guard:` に続き `0 !== 1`。検査の担当には実在しない動詞で同じ条件を試すように提案する。受け入れテストには手を加えていない。
- `check:workflows` は main の ruleset 取得が HTTP 403。照合できなかった。
- `check:skills` は APM が依存先のコミットを確認する際に GitHub が HTTP 403 を返した。再インストールの結果と、配置したスキルの一致を確認できなかった。

次の検査は完了した。

```sh
NODE_USE_ENV_PROXY=1 mise exec -- node --test acceptance/REQ-avk3.guard.test.ts \
  acceptance/REQ-ndrt.tool-category.test.ts acceptance/REQ-2cmn.mixed-change.test.ts \
  acceptance/REQ-pjre.review-route.test.ts acceptance/REQ-6edn.route-output.test.ts \
  acceptance/REQ-zvpj.unclassified-file.test.ts dev/whyline-changes.test.ts dev/change-base.test.ts
mise exec -- node node_modules/typescript/bin/tsc -p src/tsconfig.build.json --noEmit
mise exec -- node src/main.ts check --base af4d7bb8e64c3d0455070a5ab2df527581e116ab
mise exec -- node src/main.ts route --base af4d7bb8e64c3d0455070a5ab2df527581e116ab
```

- 関連検査 42 件が通り、配布用の型検査は終了 0。
- 指定の基点で `whyline check` は `{"rules":9,"violations":0}`、`whyline route` は `read-all`。両フックの設定が検査側として挙がった。
- 全体検査のうち開発用 229 件、フィクスチャ 16 件、シナリオ 18 回の照合、指示 24 件、型検査、スキル内のコマンド検査は通った。
