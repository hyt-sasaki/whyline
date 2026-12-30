# whyline での実例

| 型 | 直した例 |
|---|---|
| 1か所に書く | [PR #137](https://github.com/hyt-sasaki/whyline/pull/137) では `docs/spec/` に重ねて書いていた目的と要求の一覧を定義ファイルへのリンクに替え、写しの更新漏れを防いだ。 |
| 1か所に書く | [PR #188](https://github.com/hyt-sasaki/whyline/pull/188) では固定 Issue と GitHub Pages のロードマップを同じ集計から作り、完了した Issue の数え方をそろえた。 |
| 書けなくする | [PR #148](https://github.com/hyt-sasaki/whyline/pull/148) では開発用の道具を `dev/` に移した。製品から道具を import すると `rootDir`（`src/`）の外を参照するため、配布物の組み立てが止まる。 |
| 入口を1つにする | [PR #129](https://github.com/hyt-sasaki/whyline/pull/129) では説明資料の検査と掲載を `mise run artifacts:put` にまとめた。このコマンドは検査に通った資料だけを載せる。 |

構造で防げず検査を足した例：[PR #167](https://github.com/hyt-sasaki/whyline/pull/167) では指示ファイルと規則の一覧で ID が食い違うときに手元で直せるよう、`check:instructions` を手元と週次の点検に置いた。

## 今ある検査の探し方

- 名前と役目は `mise tasks ls`、まとめて走る検査は `mise.toml` の `check:ci` と `check` の `depends` で見る。
- 製品の決まりは `rules/` と `acceptance/` にある。ファイル名の番号から、守っている要求を `ledger/` でたどる。
- 文章だけで守っている決まりは `config/instruction-rules.cue` にある。`next` に、検査へ移す道筋が書いてあることがある。
