---
name: whyline-check
description: whyline を導入したリポジトリで、定義ファイルや APM が配置したスキルとフックを検査するときに使う。
---

# スキルとフックの配置、定義ファイルの検査

`whyline init` で作った `mise.toml` の `check` タスクに `apm audit --ci` があれば、リポジトリのルートで `mise run check` を実行する。
`apm audit --ci` が通ると、続いて `whyline check` が定義ファイルを検査する。
タスクや APM の検査がない場合は、ルートで `apm audit --ci` を実行し、通ったら `mise exec -- whyline check` を実行する。

- APM が `Drift detected` と報告したら、表示されたファイルの変更と `apm.lock.yaml` に固定した版を確かめる。
- `whyline check` が違反を報告したら、`id` で対象を特定し、`message` で理由を、`fix` で直し方を確かめる。
- `REQ-38cs` が出たら、`mise.toml` と `apm.yml` の whyline のバージョンを `fix` のとおりにそろえる。
- `SPEC-zvpj` が出たら、`fix` にある 5 つの分類から用途に合うものを選び、`ledger/paths.cue` の `paths` に行を足す。
- 比較元のコミットで未分類か `free` の場所に `paths` や `kinds` の行を足すときは、そのコミットにあるファイルの分類が一つも変わらなければ、実装と一緒に入れてよい。
- `HEAD` にその行に当たるファイルが残らなければ、実装と一緒に行を消してよいが、消したファイルは比較元のコミットの分類で数える。
- `SPEC-2cmn` が出たら、`fix` の順にファイルと `ledger/paths.cue` の行を分け、`main` に入れる前に毎回検査する。

直したら同じ手順で両方の検査をやり直し、終了コードと残った違反を報告する。
