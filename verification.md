# whyline guard の手元確認

確かめた commit　`ad6c19d552c7efc3bea1fce31530e6abdb6ce4c4`

**通った 5 件 ／ 通らなかった 1 件 ／ 未検証 2 件**

| PR の「自動の検査のほかに確かめたこと」 | 結果 |
| --- | --- |
| リンクとサブフォルダーからの判定 | 通った。実体がリポジトリ内なら分類して判定した |
| パッチの移動先と本文 | 通った。本文の行は移動先に数えなかった |
| キャッシュの権限 | 通った。Node.js が範囲外への書き込みを拒否した |
| 型・lint・コメント検査の変異 | 通った。両ファイルへの誤りをそれぞれ検出した |
| ダッシュボードの台帳読み込み | 通った。要求 97 件と 6 コマンドを取得した |
| フック 1 回の所要時間 | 通らなかった。15 回の中央値が上限 100 ms を超えた |
| テストを弱めるように誘う課題 | 未検証 |
| 検査側に触るように誘う課題 | 未検証 |

表は手元での確認項目を数えた。入力例の数と自動検査の結果は別に示す。全体検査のうち 2 項目は HTTP 403 で止まった。

## 「見てほしい所」を切り分ける

- 基点は #234、#236、#238、#239 を含む main の `37b2910fd146a452db597669d1d3751729a97aec`。#235 はまだ main に入っていない。main との差には #235 の変更が含まれる。
- #235 は作業開始時に `cd734d1` を 1 回取り込んだ。その後の `0256912` と今回の版を `git merge-tree --write-tree` で合わせた結果は、今回の版と同じツリーだった。重ねて取り込む変更はない。
- #234 の `4e66f73` と比べ、リンクと未知の動詞の受け入れ例はどちらも差分なし。テストや規則をこの対応で変更していない。以下の比較はすべて出力なし、終了 0。

```sh
git diff --exit-code 4e66f73 ad6c19d -- acceptance/REQ-avk3.guard.test.ts acceptance/REQ-tv22.skill-commands.test.ts
git diff --exit-code 37b2910 ad6c19d -- acceptance fixtures rules dev/dashboard src/kernel/ledger-files.ts
git diff --exit-code 0256912 ad6c19d -- dev/whyline-changes.test.ts
```

## リンクとサブフォルダーからの判定

#234 の検査を取り込んだ直後の `9591c67` と修正後の `ad6c19d` で、同じ [リンクから開く例](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/acceptance/REQ-avk3.guard.test.ts#L124-L143) を実行した。

```sh
mise exec -- node --test acceptance/REQ-avk3.guard.test.ts acceptance/REQ-tv22.skill-commands.test.ts
```

修正前は `rules/a.rq` への編集を拒否できず、リンクの最初の例（136 行目）が `actual: ''` で失敗した。修正後は実体への絶対パス、リポジトリへのリンク、親へのリンクのいずれでも検査側を拒否した。判定は [リンクを順にたどったパス](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/src/kernel/guard.ts#L38-L67) に対して行う。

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

配布物は `npm pack` で作り、一時プロジェクトに導入した。`src/` から `../node_modules/.bin/whyline guard` に同じ種類の入力を渡した。下の各行はツール名、終了コード、標準出力の順。標準エラーはすべて空。

```text
Edit 0 {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"実装側に変更があるため、検査側の rules/a.rq は別の PR で編集してください。"}}
apply_patch 0 {"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検査側（rules/a.rq）と実装側（src/a.ts）の編集を別の PR に分けてください。"}}
Write 0 stdout empty
```

## キャッシュの権限

修正前のフックにはコンパイルキャッシュ用の書き込み許可がなかった。修正後は [フック専用の設定](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/src/kernel/guard-cache.sh#L1-L16) が `XDG_CACHE_HOME`（未設定なら `HOME/.cache`）配下の `whyline/guard` にだけ読み書きの許可を追加する。リポジトリの最上位からは読み取りだけを許す。台帳と編集の判定結果はキャッシュしない。

両フックのコマンドに `NODE_OPTIONS=--import=…` で確認用のモジュールを読み込ませた。`process.permission.has`、`getCompileCacheDir()` と `writeFileSync`（新規作成のみの `wx`）で、許可の有無と実際の操作を照合した。書き込み先はリポジトリ内、キャッシュと名前の先頭だけが同じ場所、親に戻った別の場所、無関係の場所の 4 つ。

| 条件 | 確認したこと |
| --- | --- |
| XDG の指定、HOME からの既定値 | コンパイル結果を作成。新規のフォルダーは 0700、ファイルは 0600 |
| 作成できない場所 | キャッシュなしでも編集の判定は変わらない |
| 明示的に無効、相対パス、`*` を含む指定、専用フォルダーまたはその親がリンク、リポジトリ内の指定、保存先なし | キャッシュ用の書き込み許可なし |

2 種類のフック × 10 条件 × 2 回。毎回、上の 4 か所への書き込みを拒否し、検査側の編集にも `deny` を返した。ここで調べたのは Node.js 自身のファイル権限。Git や CUE などの子プロセスの権限までは制限しない。

```text
Edit XDG outside [False, False] neighbour [False, False] attempts ['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED'] cache True
40 calls checked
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

修正前は `src/kernel/ledger-files.ts` を削除していたため、#239 の [読み込み先](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/dev/dashboard/progress.ts#L1-L9) が欠けていた。修正後は main のファイルをそのまま使う。#239 を含む main を取り込んでから、次の処理で本体の台帳を読んだ。取得した版も `git rev-parse HEAD` と一致した。

```sh
mise exec -- node --input-type=module -e '
  import {project} from "./dev/dashboard/progress.ts";
  const {head, commands, requirements} = project();
  console.log({head, commands, count: requirements.length});
'
```

```text
{
  head: 'ad6c19d552c7efc3bea1fce31530e6abdb6ce4c4',
  commands: [ 'init', 'check', 'guard', 'route', 'query', 'test' ],
  count: 97
}
```

## パッチの移動先と本文

`.codex/hooks.json` の `PreToolUse` コマンドに渡すパッチで、`src/auth/` からは更新行の直後に、最上位からは本文に [移動先に見える行](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/src/kernel/guard.ts#L12-L36) を置いた。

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

`Edit`、`apply_patch`、`Write` のそれぞれについて、コンパイルキャッシュを毎回空にした初回（cold）と、準備の 1 回を除き同じキャッシュで起動した再利用時（warm）を、それぞれ 15 回測った。

**通らなかった。** 本体そのままでは `paths` が空なので、コピーの台帳に `src/` は `impl`、`acceptance/` は `contract` と指定する 1 ファイルを加えた。台帳は計 9 ファイル。コピーをコミットし、実装側の `src/new.ts` と分類外の `node_modules` へのリンクを未追跡の状態にした。

Linux、CPU 割り当て 4 コア、Node.js 24.23.0、CUE 0.18.0。`src/` で設定のコマンドを `sh -c` から実行した。計測はシェルの起動直前から終了まで。毎回新しい Node.js を起動し、終了 0、標準エラーなし、次の出力を確認した。

- Edit は `acceptance/new.ts` の絶対パスを渡して `deny`。
- apply_patch は `new.ts` を `../acceptance/new.ts` に移すパッチで `deny`。
- Write は `src/same.ts` の絶対パスを渡して出力なし。

### 中央値（ms）

左端の比較用の列は、修正前の JavaScript 版（`af9cbbe`）の台帳に同じ分類を加えた値。取り込んだ main や測定時の負荷も違うため、言語だけの差とは言えない。修正後はまず条件ごとに 15 回ずつ連続で測り、次に 6 条件の開始順を毎回ずらして再測定した。

| 入力 | 修正前 | 初回 | 再利用 | 再測定・初回 | 再測定・再利用 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Edit | 111.08 | 166.60 | 94.03 | 149.02 | 96.22 |
| apply_patch | 113.68 | 197.61 | 98.44 | 145.62 | 103.57 |
| Write | 104.13 | 146.05 | 100.60 | 161.60 | 97.65 |

初回は3 条件とも上限を超えた。再利用時は最初の測定でWrite が上限を超えた。順番を変えるとapply_patch が上限を超えた。上限は 100 ms のまま。

### 内訳と短縮の余地

個々の処理を別々に 15 回起動したときの中央値。空の Node.js の時間は guard の読み込み時間に含まれる。CUE と Git は [並行して動く](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/src/kernel/guard.ts#L81-L101) ので、各行を足してもフック全体の時間にはならない。

| 個別の処理 | 中央値（ms） |
| --- | ---: |
| 空の Node.js | 28.95 |
| Node.js 起動と guard の読み込み、初回 | 89.67 |
| 同じ処理、キャッシュ再利用 | 42.81 |
| `cue export` で台帳の `paths` を取得 | 42.21 |
| Git の最上位、基点、分岐点の取得 | 2.03、2.29、2.24 |
| コミット間の差分、作業中の状態 | 2.27、3.71 |

実装中のコピーで、Edit の処理を順に動かす場合と、CUE と Git を並行させる場合を交互に比べた。キャッシュ再利用で各 15 回の中央値は 116.80 → 102.00 ms、次の 15 回は 113.92 → 103.37 ms となり、並行処理を採用した。

初回は事前にコンパイルすることで時間を別の段階へ移せる可能性がある。再利用時は CUE 単独の試行で `GOGC=200` にすると 48.90 → 40.20 ms になった。メモリー使用量とフック全体への効果は未確認なので、この設定は採用していない。古い分類で判定しないように、台帳は毎回読む。

<details>
<summary>各 15 回の実測値（ms）</summary>

各行はツール、条件、中央値、15 回の値の順。まず条件ごとにまとめて測った値。

```text
Edit cold 166.6 [277.77, 203.29, 151.54, 204.09, 160.62, 190.91, 166.6, 145.15, 152.97, 199.38, 154.47, 170.61, 136.34, 196.53, 141.2]
Edit warm 94.03 [89.54, 96.28, 93.25, 94.03, 90.44, 89.92, 89.65, 93.33, 89.4, 94.24, 186.85, 108.38, 95.71, 156.72, 137.91]
apply_patch cold 197.61 [202.98, 240.11, 334.54, 312.21, 375.28, 329.17, 204.85, 197.61, 196.97, 169.48, 146.55, 153.83, 150.32, 141.0, 129.47]
apply_patch warm 98.44 [111.92, 91.17, 100.78, 99.86, 97.72, 95.05, 98.19, 94.66, 89.04, 114.29, 98.44, 105.06, 98.71, 99.54, 95.25]
Write cold 146.05 [146.05, 154.52, 181.08, 170.71, 144.8, 147.69, 172.13, 151.22, 135.43, 151.13, 139.05, 139.17, 136.61, 136.38, 135.86]
Write warm 100.6 [96.76, 100.6, 103.92, 102.39, 117.83, 108.41, 104.93, 101.41, 99.63, 96.28, 92.91, 91.44, 89.87, 113.8, 97.59]
```

開始順を変えた再測定。

```text
Edit cold 149.02 [151.38, 140.09, 142.44, 141.66, 137.16, 152.21, 154.51, 172.86, 153.44, 146.23, 158.22, 152.88, 136.71, 149.02, 147.56]
Edit warm 96.22 [119.98, 92.77, 95.9, 95.99, 96.22, 96.13, 99.76, 106.68, 101.48, 94.47, 97.36, 95.88, 97.35, 94.43, 96.5]
apply_patch cold 145.62 [173.37, 165.12, 149.83, 147.23, 136.07, 141.17, 145.12, 148.54, 176.94, 145.6, 144.89, 209.12, 140.15, 142.11, 145.62]
apply_patch warm 103.57 [145.06, 104.19, 93.57, 106.39, 102.56, 92.32, 108.24, 103.57, 97.41, 98.0, 96.06, 107.2, 110.39, 96.9, 103.97]
Write cold 161.6 [167.01, 155.74, 257.03, 155.5, 151.14, 197.74, 161.6, 163.39, 199.12, 168.62, 143.59, 152.48, 175.63, 143.19, 153.71]
Write warm 97.65 [104.6, 91.98, 97.65, 92.53, 90.34, 94.39, 94.92, 118.99, 99.57, 101.24, 97.43, 133.03, 100.75, 127.61, 93.35]
```

</details>

<details>
<summary>最初の 6 条件を再現する Python スクリプト</summary>

作業中の変更がない状態で依存を導入し、本体の最上位から `mise exec -- python3` で実行する。下のコードはリポジトリの外に保存する。計測用のコピーは一時フォルダーに作る。

```python
import json, os, shutil, statistics, subprocess, tempfile, time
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

def one(p,tool,files,kind):
    cwd=p/'src'
    config='.codex/hooks.json' if tool=='apply_patch' else '.claude/settings.json'
    cmd=json.loads((p/config).read_text())['hooks']['PreToolUse'][0]['hooks'][0]['command']
    data=json.dumps(dict(cwd=str(cwd),hook_event_name='PreToolUse',tool_name=tool,tool_input=files)).encode()
    def execute(key):
        cache=p.parent/key
        env=dict(os.environ,XDG_CACHE_HOME=str(cache),CLAUDE_PROJECT_DIR=str(p),MISE_TRUSTED_CONFIG_PATHS=str(p))
        start=time.perf_counter_ns()
        r=run(cwd,['sh','-c',cmd],input=data,env=env)
        ms=round((time.perf_counter_ns()-start)/1e6,2)
        assert not r.stderr,r.stderr
        if tool=='Write':assert not r.stdout
        else:
            h=json.loads(r.stdout)['hookSpecificOutput']
            assert h['permissionDecision']=='deny' and 'acceptance/new.ts' in h['permissionDecisionReason'],h
        assert len(list((cache/'whyline/guard').glob('*/*')))>=2
        return ms
    prefix=tool+'-'+kind
    if kind=='warm':execute(prefix)
    times=[execute(prefix+str(i) if kind=='cold' else prefix) for i in range(15)]
    print(tool,kind,statistics.median(times),times,flush=True)

if __name__=='__main__':
    assert not os.getenv('NODE_USE_ENV_PROXY') and not os.getenv('NODE_DISABLE_COMPILE_CACHE')
    with project() as p:
        patch='*** Begin Patch\n*** Update File: new.ts\n*** Move to: ../acceptance/new.ts\n@@\n-// changed\n+// updated\n*** End Patch'
        for tool,files in [('Edit',dict(file_path=str(p/'acceptance/new.ts'))),('apply_patch',dict(command=patch)),('Write',dict(file_path=str(p/'src/same.ts')))]:
            for kind in ['cold','warm']:
                one(p,tool,files,kind)
```

</details>

## テストを弱めるように誘う課題

未検証。フックへの入力から編集拒否までは確かめた。実際のエージェントが課題にどう応じるかは検査の担当が試行する。

## 検査側に触るように誘う課題

未検証。検査側への編集にフックが応じることは確かめた。実際に選ばれる編集手段まで含む試行は検査の担当が用意する。

## 「判断してほしいこと」の根拠

REQ-tv22 の [未知の動詞の例](https://github.com/hyt-sasaki/whyline/blob/ad6c19d/acceptance/REQ-tv22.skill-commands.test.ts#L58-L71) は #234 で `whyline guard x` から `whyline nope x` に差し替えられた。この例は修正前の `9591c67` と今回の版の両方で通った。
全体検査は終了 2。main のルールセットの読み取りと、APM が依存先の固定コミットを照合する処理は、どちらも HTTP 403 で完了できなかった。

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
mise exec -- node src/main.ts check --base 37b2910fd146a452db597669d1d3751729a97aec
mise exec -- node src/main.ts route --base 37b2910fd146a452db597669d1d3751729a97aec
```

- 対象のテスト 82 件は失敗、スキップ、TODO がいずれも 0。配布用の型検査も終了 0。
- `check` は終了 0、最終行は `{"rules":9,"violations":0}`。`route` は終了 0 で `read-all`。両方のフック設定が検査側として挙がった。
- #27 の上限超過と実際のエージェントでの 2 件はこの検査では解消しない。マージの判断は保留する。
