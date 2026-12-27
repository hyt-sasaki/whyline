# whyline test が途中終了を見逃さないことの確認

確かめた commit は `7eef26dc4502186b087ed94f5b580c8c4c150b4b` 。

**追加の確認**　通った 2 件、通らなかった 0 件。**外部との照合**　未検証 3 件。通常の `mise run check` は終了 2 で失敗した。

1. main の必須チェックと workflow の一致。通常は `fetch failed`、プロキシを明示した補足実行では HTTP 403。
2. APM の外部パッケージを再取得した結果と配置済みファイルの一致。HTTP 403 で `drift` と `skill-subset-consistency` を確認できなかった。
3. GitHub 上の PR 本文の ID と、この PR の最新コミットにある定義の一致。Issue #254 の `body:check` も終了 0 だが警告が出た。本文案の REQ-29tc と REQ-3xr7 は手元で定義と照合済み。

PR 本文「自動の検査のほかに確かめたこと」と「判断してほしいこと」を補う。
[要求](https://github.com/hyt-sasaki/whyline/blob/7eef26d/ledger/specs.cue#L113-L119) と [判定を変えた理由](https://github.com/hyt-sasaki/whyline/blob/7eef26d/ledger/decisions.cue#L295-L302) を参照。

## 1. 実装待ちの失敗後に途中終了した場合

- 確かめたこと　1 件目の失敗がすでに届いても、2 件目が途中で終われば実装待ちのファイルを違反にする。
- 自動の検査で足りない理由　[受け入れテスト](https://github.com/hyt-sasaki/whyline/blob/df454e5/acceptance/REQ-29tc.finished-test-file.test.ts#L29-L67) は合格後の途中終了を含むが、失敗後の途中終了は含まない。
- 確かめ方と結果　配布用パッケージの `whyline test` で、実装待ちの 1 件目を失敗させた。2 件目で 50 ms 待って `process.exit(0)` を呼ぶと、変更前の終了 0 が、変更後は相対パス付きの違反 1 件、終了 1 に変わった。2 件目も通常の失敗にすると、変更前後とも実装待ち 2 件、違反 0 件で終了 0 になった。通った。
- これで足りると言える理由　同じ 1 件目で 2 件目の終わり方だけを変えた。失敗の件数で完了を決めるとこの 2 通りを区別できない。[集計の照合](https://github.com/hyt-sasaki/whyline/blob/7eef26d/src/tools/test.ts#L79-L86) と [違反を返す条件](https://github.com/hyt-sasaki/whyline/blob/7eef26d/src/tools/test.ts#L98-L129) を追える。

<details>
<summary>配布版で再現するコマンドと出力</summary>

変更前は #255 の `df454e5689bea001428263acde14c4a878f36e5a` 、変更後は冒頭のコミット。各版で依存を準備し、リポジトリのルートから実行する。テスト用の一時リポジトリは終了時に消える。

```sh
mise exec -- node --input-type=module <<'NODE'
import { sandbox } from "./dev/sandbox.ts";
import { GOAL, REQ, SPEC, ledger, pendingMarker } from "./acceptance/run.ts";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

sandbox((dir) => {
  for (const name of ["typescript", "@types"]) {
    symlinkSync(resolve("node_modules", name), join(dir, "node_modules", name), "dir");
  }
  mkdirSync(join(dir, "acceptance/深い 階層"), {recursive:true});
  mkdirSync(join(dir, "ledger/pending"), {recursive:true});
  const req = 'nodes: "REQ-0003": {kind: "Req", goal: "GOAL-0001", statement: "s", verify: "test"}';
  writeFileSync(join(dir, "ledger/case.cue"), ledger(GOAL, REQ, SPEC, req));
  writeFileSync(join(dir, "ledger/pending/REQ-0003.cue"), pendingMarker("REQ-0003"));
  const file = join(dir, "acceptance/深い 階層/REQ-0003.behaviour.test.ts");
  for (const last of ['process.exit(0)', 'throw Error("expected")']) {
    writeFileSync(file, `import { test } from "node:test";
test("first", () => { throw Error("example"); });
test("second", async () => {
  await new Promise(resolve => setTimeout(resolve, 50));
  ${last};
});
`);
    const r = spawnSync("./node_modules/.bin/whyline", ["test"], {cwd:dir, encoding:"utf8"});
    if (r.error || r.stderr) throw r.error ?? Error(r.stderr);
    console.log(last, "exit", r.status);
    process.stdout.write(r.stdout);
  }
});
NODE
```

変更前（#255 の df454e5）

```text
process.exit(0) exit 0
{"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: 実装待ちのテスト「first」が失敗しました: example","fix":"実装でテストを通し、実装待ちの印を外してください"}
{"rules":0,"violations":0}
throw Error("expected") exit 0
{"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: 実装待ちのテスト「first」が失敗しました: example","fix":"実装でテストを通し、実装待ちの印を外してください"}
{"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: 実装待ちのテスト「second」が失敗しました: expected","fix":"実装でテストを通し、実装待ちの印を外してください"}
{"rules":0,"violations":0}
```

変更後（7eef26d）

```text
process.exit(0) exit 1
{"rule":"REQ-29tc","verdict":"violation","id":"REQ-0003","message":"acceptance/深い 階層/REQ-0003.behaviour.test.ts: 受け入れテストが最後まで動いたことを確認できませんでした","fix":"acceptance/深い 階層/REQ-0003.behaviour.test.ts にテストを 1 件以上書き、途中で終了しないように直してください"}
{"rules":0,"violations":1}
throw Error("expected") exit 0
{"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: 実装待ちのテスト「first」が失敗しました: example","fix":"実装でテストを通し、実装待ちの印を外してください"}
{"rule":"REQ-8nye","verdict":"pending","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: 実装待ちのテスト「second」が失敗しました: expected","fix":"実装でテストを通し、実装待ちの印を外してください"}
{"rules":0,"violations":0}
```

</details>

<details>
<summary>同じ CLI で調べたほかの条件と出力の抜粋</summary>

通常と実装待ちで 18 通りずつを変更前後で比較した。空ファイル、空のスイート、読み込み時・最初のテスト・合格後・失敗後・終了処理での途中終了、集計に似た文字列の標準出力を含む。合格、skip と todo、通常の失敗、入れ子、スイート、読み込みエラー、終了 7、スイート登録時の例外、別ファイルでのテスト定義、別の階層に同名ファイルがある場合も調べた。

空のスイート（通常、変更前 → 変更後）

```text
{"rules":0,"violations":0}
exit 0

{"rule":"REQ-29tc","verdict":"violation","id":"REQ-0003","message":"acceptance/深い 階層/REQ-0003.behaviour.test.ts: 受け入れテストが最後まで動いたことを確認できませんでした","fix":"acceptance/深い 階層/REQ-0003.behaviour.test.ts にテストを 1 件以上書き、途中で終了しないように直してください"}
{"rules":0,"violations":1}
exit 1
```

スイート登録時の例外（実装待ち、変更前 → 変更後）。エラーの理由はそのままに、フォルダーを含むパスを表示する。

```text
{"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003","message":"REQ-0003.behaviour.test.ts: テスト「group」が失敗しました: failed suite","fix":"テストの失敗を確認し、原因を直してください"}
{"rules":0,"violations":1}
exit 1

{"rule":"REQ-8nye","verdict":"violation","id":"REQ-0003","message":"acceptance/深い 階層/REQ-0003.behaviour.test.ts: テスト「group」が失敗しました: failed suite","fix":"テストの失敗を確認し、原因を直してください"}
{"rules":0,"violations":1}
exit 1
```

</details>

## 2. whyline test の所要時間

- 確かめたこと　テスト数とファイル数を変えたときの所要時間と、出力・終了コードの一致。
- 自動の検査で足りない理由　REQ-3xr7 で測るのは `whyline check` で、今回の処理は含まない。
- 確かめ方と結果　Linux、CPU 上限 4 コア、Node.js 24.23.0。変更前と変更後を同じ作業ディレクトリで各 1 回動かしてから、先に動かす版を交互に替え、1 条件につき各 12 回、計 96 回を測った。通常のテストは空の関数、実装待ちは例外を投げる関数にした。条件ごとに標準出力と終了コードが一致し、標準エラーは空だった。出力の比較は通った。
- これで足りると言える理由　1 ファイルのままテスト数を増やした場合と、各 1 件でファイル数を増やした場合を分けた。1,000 件では中央値が 42 ms 増えた。時間の合格基準は設けていない。測定値は今回の 4 条件に限る。

中央値（変更前 → 変更後）

```text
1 ファイルに 1 件　642 → 602 ms
1 ファイルに 1,000 件　819 → 861 ms
8 ファイルに各 1 件　2,688 → 2,301 ms
実装待ちの 1 ファイルに 1 件　696 → 686 ms
```

<details>
<summary>計測したコマンドと各回の所要時間（ms）</summary>

各版を npm pack で作り、一時ディレクトリへインストールした。Node.js の performance.now() で子プロセスを起動する直前から終了までを測った。パッケージの作成・インストール・初回の実行は含めていない。

```sh
./node_modules/.bin/whyline test
```

```text
1 ファイルに 1 件
変更前  564.48, 647.23, 818.45, 862.52, 892.96, 606.37, 610.82, 601.62, 637.08, 651.38, 550.76, 689.62
変更後  558.51, 530.99, 658.66, 906.73, 756.16, 637.60, 613.88, 628.57, 590.09, 534.43, 482.63, 531.42
中央値  642 → 602 ms  最大  893 → 907 ms

1 ファイルに 1,000 件
変更前  736.34, 916.41, 1007.75, 803.51, 824.95, 905.58, 813.74, 967.82, 735.52, 919.21, 780.27, 641.68
変更後  885.07, 851.19, 818.33, 885.65, 732.86, 983.27, 931.64, 858.54, 823.78, 936.50, 864.05, 733.07
中央値  819 → 861 ms  最大  1,008 → 983 ms

8 ファイルに各 1 件
変更前  2461.48, 3159.90, 2664.34, 2086.51, 3103.04, 2085.01, 3224.80, 2711.81, 3006.14, 2488.90, 2886.66, 2377.69
変更後  2407.29, 2831.69, 2271.10, 1938.32, 3151.31, 2204.47, 2048.41, 1923.55, 2938.53, 2371.69, 2330.85, 2269.93
中央値  2,688 → 2,301 ms  最大  3,225 → 3,151 ms

実装待ちの 1 ファイルに 1 件
変更前  710.82, 749.77, 853.90, 693.98, 697.74, 790.69, 831.07, 635.32, 691.70, 590.50, 667.30, 619.63
変更後  879.34, 940.68, 682.43, 741.81, 700.22, 747.05, 689.65, 648.78, 612.12, 627.48, 631.53, 637.88
中央値  696 → 686 ms  最大  854 → 941 ms
```

</details>

## 受け入れテストと通常の検査

[受け入れテストの原本](https://github.com/hyt-sasaki/whyline/blob/df454e5/acceptance/REQ-29tc.finished-test-file.test.ts#L29-L67) は変更していない。変更前は最初のテストでの途中終了を見逃し、テスト自体が失敗した。変更後は合格した。

<details>
<summary>変更前の失敗と変更後の合格</summary>

```sh
mise exec -- node --test acceptance/REQ-29tc.finished-test-file.test.ts
```

変更前（抜粋）

```text
✖ a test file that does not run to the end is a violation, even when it exits with 0 (984.113568ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1232.904335

✖ failing tests:

test at acceptance/REQ-29tc.finished-test-file.test.ts:29:1
✖ a test file that does not run to the end is a violation, even when it exits with 0 (984.113568ms)
  AssertionError [ERR_ASSERTION]: exits in the first test

  {"rules":0,"violations":0}

  0 !== 1
exit 1
```

変更後

```text
✔ a test file that does not run to the end is a violation, even when it exits with 0 (13092.687354ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 13273.364637
exit 0
```

受け入れファイルの SHA-256 は両方とも `40db3442a608cf4dd96bf6332c3a73cbafc3013e8b5e021c3070a3069d688709` 。

</details>

<details>
<summary>関連テスト、全タスクの結果と外部照合の内訳</summary>

```sh
mise exec -- node --test acceptance/REQ-29tc.finished-test-file.test.ts
mise exec -- node --test acceptance/REQ-8nye.pending.test.ts dev/audit-weekly.test.ts
mise exec -- node --test acceptance/REQ-3xr7*.test.ts
mise run check
mise run --continue-on-error check
```

実装待ちと週次集計の関連テストは 15 件合格。REQ-3xr7 では REQ 数を 196、392、784 件にしたときの中央値が 1,048、1,371、2,052 ms で、倍率は 1.31 倍と 1.50 倍だった。

通常の check は check:workflows で中断した。失敗後もほかのタスクを実行した結果の抜粋を示す。受け入れ 25 ファイルのうち既存の REQ-avk3 は実装待ちのまま。シナリオ 3 本の 18 項目が通った。

```text
[check:ledger] {"rules":9,"violations":0}
[check:ledger] ℹ tests 16
[check:ledger] ℹ pass 16
[check:ledger] ℹ fail 0
[check:ledger] ℹ cancelled 0
[check:ledger] ℹ skipped 0
[check:ledger] ℹ todo 0
[scenarios] Finished in 36.81s
[check:dev-tools] ℹ tests 242
[check:dev-tools] ℹ pass 242
[check:dev-tools] ℹ fail 0
[check:dev-tools] ℹ cancelled 0
[check:dev-tools] ℹ skipped 0
[check:dev-tools] ℹ todo 0
[check:ledger] {"rules":0,"violations":0}
ERROR 2 task(s) failed:
[check:workflows] exited with status 2
[check:skills] exited with status 1
```

個別の実行結果（抜粋）

```text
mise run check:workflows
workflow を照合できません: fetch failed
exit 2

mise exec -- node --use-env-proxy .github/workflows/check-workflows.ts
workflow を照合できません: main の ruleset が読めません（HTTP 403）
exit 2

mise run check:skills
[x] 2 of 8 check(s) failed
exit 1

mise run body:check 254
本文の ID を確認できませんでした。番号と gh の認証・通信、定義ファイルを確認してください。
exit 0
```

</details>
