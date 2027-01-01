# マイルストーンの終わりに機能の独立を点検する

検査の担当は[機能の独立](viewpoints/VIEW-p4k7.functional-independence.md)に沿って二つの表を作り、管理者がマイルストーンを終えてよいか判断する材料を点検 Issue に残す。

## 1. 比べる範囲をそろえる

対象のマイルストーン、GOAL、調べる `main` のコミット SHA を固定し、その版の `ledger/specs.cue` と `ledger/AGENTS.md` から対象の REQ か SPEC を選び、外した REQ か SPEC と理由も記す。
REQ か SPEC の取り決めとコードだけにある選択から決定を洗い出し、何を選んだかが分かる名前を付け、実装するファイルをすべて領域ごとにまとめる。
前回の点検 Issue の JSON から決定の ID と領域の区切り（`src/kernel`、`src/tools` など）を引き継ぎ、追加・削除・分割・統合には理由を添える。
初回はその旨を記し、前回がコメントだけなら、そこから読み取れる範囲に比較を限る。

## 2. 根拠を確かめて辺を記録する

呼び出し箇所とテストをたどり、同じファイルにある、import している、同じテストを通るというだけで影響を認めない。
解釈が分かれたマスだけ、使い捨ての作業コピーで決定を一つ変え、該当する既存テストの変更前後の結果を残す。
変異を入れてもテストが通ったことだけでは、影響がないと判断できない。

両表の正本は JSON の辺の一覧とし、表 1 の各マスを `req_decision` に、表 2 の各マスを `decision_area` に一件ずつ、`mark` と `evidence` を付けて記録する。
`decisions` に決定の ID と名前を列挙し、`dec` に対応する台帳の Decision の ID を並べる（なければ `[]`）。
次の架空の見本では、表 1 の対角に置く組にだけ `primary: true` を付け、その決定を主とする理由も `evidence` に含めている。

```json
{
  "sha": "0000000000000000000000000000000000000000",
  "goal": "GOAL-0001",
  "decisions": [
    {"id": "C01", "name": "空欄をエラーにする", "dec": ["DEC-0001"]},
    {"id": "C02", "name": "エラーなら 1 を返す", "dec": []}
  ],
  "req_decision": [
    {"req": "REQ-0001", "decision": "C01", "primary": true, "mark": "X", "evidence": "core/input.ts:8 で空欄の判定を決める"},
    {"req": "REQ-0001", "decision": "C02", "mark": "·", "evidence": "cli/run.ts:5 判定後にだけ番号を選び、判定には戻さない"},
    {"req": "REQ-0002", "decision": "C01", "mark": "X", "evidence": "cli/run.ts:4 空欄の判定結果で終了コードが変わる"},
    {"req": "REQ-0002", "decision": "C02", "primary": true, "mark": "M", "evidence": "cli/run.ts:5 でエラー時の番号を直接選ぶ。1 を 0 に変えると exit.test.ts:7 の終了コード検査が失敗"}
  ],
  "decision_area": [
    {"decision": "C01", "area": "core", "mark": "X", "evidence": "core/input.ts:8 空欄を判定"},
    {"decision": "C01", "area": "cli", "mark": "·", "evidence": "cli/run.ts:4 判定結果を受け取るだけ"},
    {"decision": "C02", "area": "core", "mark": "?", "evidence": "core の例外時の経路は未確認"},
    {"decision": "C02", "area": "cli", "mark": "X", "evidence": "cli/run.ts:5 終了コードを選ぶ"}
  ]
}
```

## 3. 並べ替えて前回と比べる

[観点](viewpoints/VIEW-p4k7.functional-independence.md)に従って表 1 を並べ替え、順序、判定、保留した部分、輪を作る REQ か SPEC と決定、矢印ごとの根拠を示す。
表 2 で散らばりを調べ、各 REQ か SPEC について表 1 の `X` か `M` の決定から表 2 の `X` か `M` の領域をたどり、根拠にある実装ファイルを拾う。
前回からの行・列・印・根拠・判定の変化と、増えた輪や散らばり、解消したものを挙げ、区切りや調査範囲を変えた影響と実装の変化を分ける。

輪があれば `ledger/AGENTS.md` の「見た目で変えない」に従い、まず複数の REQ か SPEC に同じ取り決めがないか調べ、次にコードを調べる。
散らばった決定と輪を作る決定は、一件ごとに「直す Issue」へのリンクか「残す理由」を記し、管理者が採用した「直す Issue」の件数を数える。
管理者の承認を受けて、この二種類の決定だけを台帳の Decision に上げる。

## 4. 点検 Issue に載せる

両表で決定の ID が一致し、各マスに印と根拠が一件ずつあることを確認し、正本の JSON から二つの表を載せた HTML を作る。
点検 Issue の [Artifacts](../issue-pr-artifacts/SKILL.md) に、正本の JSON は `edges`（`generic`）、そこから作った HTML は `matrices`（`embedded_html`）の名前で載せる。
同じ Issue に対象と除外理由、前回へのリンクと差分、判定と保留、決定ごとの対応と採用件数を残し、掲載した両表から根拠をたどれることを確かめる。
点検結果はリポジトリにコミットしない。
