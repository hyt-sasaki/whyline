# アイデアの種を仕分ける

種は GitHub の外に置いてよい。仕分け資料には似た Issue を載せるが、自動で採否を決めない。公開する要約・理由・観点は、担当が Issue に載せられる内容か確認する。

## アダプタの約束

[設定例](../config/idea-seeds.example.json) をコピーし、`read` の `/path/to/seed-notes` を仕分け用のフォルダのパスに置き換える。
`privateHosts` には公開しないホスト名を指定する。

`read` と任意の `writeBack` は実行ファイルと引数を順に並べる JSON 配列。シェルは介さない。 `read` は標準入力を使わず、成功時は終了 0 で標準出力に 1 行 1 件の JSON を返す。種がなければ 0 行で終了 0。失敗時は終了 1 とし、診断を標準エラーに出す。呼び出し側は 0 以外を失敗と扱い、stdout の途中までは使わない。ログに秘密を残さないため、標準エラーは中継しない。

```jsonl
{"id":"seed-01","title":"期限を表示する","summary":"現在の確認期限を表示したい。","candidate":"product","origin":"usage","firstSeen":"2026-12-12","lastSeen":"2026-12-19","publicRefs":["https://example.com/time"],"privateRef":"https://notes.example.org/seed-01","targets":[]}
```

`id`（置き場で安定）、`title`（一行・256文字以内）、`summary`、`firstSeen`、`lastSeen` は必須。日付は UTC の YYYY-MM-DD。 `candidate` は `product / dev / drop`、`origin` は `usage / idea`。どちらも無くてよい。 `publicRefs` はアクセス制限や秘密を含まない URL の配列、`privateRef` は置き場の参照、`targets` は dev の見直し指標名の配列で、いずれも省略できる。 `privateRef` は資料や Issue に転記しない。

タイトル・要約・理由・観点にはリンクを書かず、公開する URL は種ごとに `publicRefs` に1件ずつ書く。
上の例では、仕分け資料と投稿案の「公開資料」に `https://example.com/time` が載る。

文章に `//`、`](`、`<`、`%2e` などのパーセント符号化、`&sol;` などの文字参照があると、表示前に処理が止まる。
`publicRefs` に登録済みの URL も文章からは外す。
`privateRef` の値や `privateHosts` のホストとそのサブドメインは、文章にも「公開資料」にも載せない。
コマンドは `publicRefs` の URL を正規化してから、非公開の参照に当たらないかを確かめる。

`writeBack` は Issue 作成後、標準入力で次の 1 行を受け取る。終了 0 なら成功、終了 1（またはその他の非 0）なら失敗。失敗しても GitHub の Issue は消さない。公開時の出力に出た番号を書き戻し、同じ入力をそのまま再送しないこと。 stdout は使わない。

```jsonl
{"id":"seed-01","issue":42}
```

同じ `id` の行は一つにまとめ、現入力内の行数を出た回数として数える。過去の回数も見たい場合はアダプタが履歴の行を返す。
仕分け資料と投稿案は、同じ `id` の行をまとめる前に読み取った全行の `privateRef` と照合する。
古い行や、投稿案にしなかった別の種の参照先が要約や理由に含まれていても、表示や公開の前に処理が止まる。

既定の Markdown アダプタは指定フォルダの直下の通常の `.md` ファイルを一つずつ読み、先頭の YAML プロパティだけを使う。ファイルの本文・シンボリックリンク・子フォルダには触れない。指定するフォルダには仕分けの対象にするファイルだけを置く。

## 手元で仕分ける

1. `mise run ideas:triage -- <設定.json>` で仕分け資料を出す。Issue のタイトル・本文から似た候補を最大 3 件並べ、未完了・終了の両方を対象にする。似ているだけでは同一とみなさない。実利用の種を先に出し、`lastSeen` から14日（設定可）たった種は期限切れにする。再び出てきて `lastSeen` が更新されれば戻る。
2. 仕分け結果は 1 行につき `id`、`action`（`promote / drop / hold`）、`reason`、`viewpoint` を書く。 `promote` には `track`（`product / dev`）も付ける。結果ファイルは判断の控えとして手元に残す。
3. `mise run ideas:triage -- <設定.json> <仕分け結果.jsonl>` で投稿予定の本文を確認する。公開してよければ、手元で同じコマンドに `--publish` を足す。`--publish` を付けたときも、投稿案の検査で1件でも問題が見つかれば、Issue は1件も作らない。この検査は機密性の判定を代わりに行うものではない。
4. 公開には対象リポジトリの Issue 作成権限、`from:seed` と `kind:decision` のラベル、dev の場合は開いている「開発者体験」マイルストーンが必要。 `product` はマイルストーンを付けず `kind:decision` を付ける。両方に `from:seed` を付ける。ラベルやマイルストーンはこのコマンドでは作らない。
