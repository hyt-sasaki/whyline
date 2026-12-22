---
name: whyline-check
description: whyline を導入したリポジトリで、定義ファイルや APM が配置したスキルとフックを検査するときに使う。
---

# スキルとフックの配置、定義ファイルの検査

`whyline init` の雛形を使っている場合は、リポジトリのルートで `mise run check` を実行する。
`apm audit --ci` が通ると、続いて `whyline check` が定義ファイルを検査する。
雛形の `check` タスクがない場合は、ルートで `apm audit --ci` を実行し、通ったら `./node_modules/.bin/whyline check` を実行する。

- APM が `Drift detected` と報告したら、表示されたファイルの変更と `apm.lock.yaml` に固定した版を確かめる。
- `whyline check` が違反を報告したら、`id` で対象を特定し、`message` で理由を、`fix` で直し方を確かめる。

直したら同じ手順で両方の検査をやり直し、終了コードと残った違反を報告する。
