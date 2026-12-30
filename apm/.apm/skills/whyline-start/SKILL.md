---
name: whyline-start
description: 新しいプロジェクトで目的と制約を聞き取り、whyline を導入して最初の GOAL・GROUP・REQ を検査するときに使う。
---

# 新しいプロジェクトで最初の定義を検査する

1. 誰のために何を実現したいか、達成の目安、予算（かけてよい時間や費用）、制約と譲れない点を利用者に聞く。最初に確かめる振る舞いを決める。
2. 公開する場合は[公開リポジトリで使うときの手引き](https://github.com/hyt-sasaki/whyline/blob/9516b328ef05309c8aae3730ba9d509d5493cfd6/docs/public-repositories.md)を利用者と確認する。
3. 新しいプロジェクトのルートで作業し、まだ Git リポジトリでなければ `git init -b main` を実行する。
4. 配布元のルートで `git rev-parse HEAD` が出すコミット SHA を記録し、そのコミットで `npm ci` と `npm pack` をこの順に実行する。
   `@types/node` は配布元の `src/template/mise.toml` にある Node.js と同じメジャーバージョンを選ぶ。
   新しいプロジェクトのルートに戻り、`mkdir -p vendor` を実行する。
   `npm pack` で作ったファイルを `cp "<配布物のパス>.tgz" vendor/whyline-kit.tgz` でコピーする。
   例えば Node.js 24 なら `npm install --save-dev "./vendor/whyline-kit.tgz" typescript @types/node@24` で `@whyline/kit` の CLI と型検査に必要なパッケージを入れる。
   受け入れテストで `import.meta` を使えるように、インストール後に `npm pkg set type=module` を実行する。
   `package.json` に `"type": "commonjs"` があっても、このコマンドで `"type": "module"` に書き換わる。
   `package.json` と `package-lock.json` で `@whyline/kit` の参照先が `file:vendor/whyline-kit.tgz` になっていることを確認する。

   記録した SHA のスキルとフックをまだ入れていなければ、GitHub から入れる手順 5 と、手元の配布元から入れる手順 6 のどちらか一方を選ぶ。
   別の環境でも検査するなら手順 5 を選ぶ（手順 6 では検査時に配布元の `apm/` が同じ場所に必要になる）。
   同じコミットのスキルとフックをすでに入れていれば、手順 7 に進む。
5. GitHub から入れる場合は `apm install "hyt-sasaki/whyline/apm#<コミット SHA>" --target claude,codex` を実行し、手順 7 に進む。
6. 手元の配布元で試す場合は `apm install "<同じコミットの配布元の絶対パス>/apm" --target claude,codex` を実行する。
7. GitHub を使う場合は `./node_modules/.bin/whyline init` を、使わない場合は `./node_modules/.bin/whyline init --ci none` を実行する。
   `whyline init` は質問しない。生成された `mise.toml` の内容を確認してから `mise trust` を実行する。

   `--ci` を省くか `--ci github` を指定すると、`.github/workflows/check.yml` がなければ作成する。作成したファイルには、GitHub Actions で PR ごとに `mise run ci` を実行する設定が入っている。
   `--ci none` ならこのファイルは作らないので、手順 8 の対象から外し、自分の CI から `mise run ci` を呼ぶ。
   `mise run ci` は `mise run check` が通ったときだけレビューの区分と理由を出力する。生成した GitHub Actions の設定では、この出力が実行結果の要約に載る。

   推奨の四つ（強制 push、`git reset --hard`、`git clean`、作業フォルダーの外の `rm -rf`）のうち、実行前に止めたいものを利用者に聞く（複数可、なしでもよい）。
   `git push --force-with-lease` と `git clean -n` は許すが、最後の決まりを選ぶと作業フォルダーの外にある `/tmp` のファイルを消す `rm -rf` も止める。
   何も選ばなければ `policy/` を作らず、決まりを評価する OPA も追加しない。

   止めたい操作を一つでも選んだときだけ、新しいプロジェクトのルートで `mise use --path mise.toml aqua:open-policy-agent/opa@1.23` を実行し、`mise.toml` と `mise.lock` の両方に OPA が入ったことを確かめる。
   `policy/shell.rego` に次の `package` と `import` を書き、選んだ操作の `deny` 行だけを加える。

   ```rego
   package policy

   import data.whyline.shell

   # 強制 push
   deny contains msg if some msg in shell.git_force_push

   # git reset --hard
   deny contains msg if some msg in shell.git_reset_hard

   # git clean
   deny contains msg if some msg in shell.git_clean

   # 作業フォルダーの外の rm -rf
   deny contains msg if some msg in shell.rm_rf_outside
   ```

8. `.gitignore` に `node_modules/` を追加する。
   新しいプロジェクトにまだコミットがなければ、変更を検査するための比較元はなくてよい。
   すでにコミットがあれば、比較元の `origin/main` または `main` を確認する。
   `whyline guard` は `origin/main`（なければ `main`）の `policy/` を読むので、止めたい操作を選んだ場合は `policy/shell.rego`（分類は `check`）も最初のコミットに含める。
   複製先で `npm ci` が配布物を読めるように、`vendor/whyline-kit.tgz`、`package.json`、`package-lock.json` を一緒にコミットする。
   `.gitignore` と手順 4〜7 で作ったファイル一式（`vendor/whyline-kit.tgz`、`package.json`、`package-lock.json`、`apm.yml`、`apm.lock.yaml`、`.agents/`、`.claude/`、`.codex/`、`mise.toml`、`mise.lock`、`ledger/`、`.github/workflows/check.yml`）を `git status --short --untracked-files=all` で確認する。
   `whyline init` が作る `ledger/paths.cue` では、ここまでに導入したファイルは分類済み。
   ほかにファイルを追加し、どの分類にも当たらない場合だけ、手順 9 の `schema.cue` の `#PathClass` を参照して `paths` に分類を書き足す。
   まだコミットがなければ、`.gitignore` と手順 4〜7 で作ったファイル（`.github/workflows/check.yml` を含む）を `main` にコミットする。

   Claude Code と Codex の `PreToolUse` フックは、コマンドの決まりを選ばなくても、`src/` だけを変えたブランチで `policy/` を編集しようとすると止める。
   Codex ではプロジェクトを信頼して開き直し、`/hooks` で `.codex/hooks.json` の `Bash` と `apply_patch` の起動コマンドを確認してから、それぞれを信頼する。
   Codex は信頼していないフックを実行しないので、更新で内容が変わったらもう一度確認する。
   どちらのエージェントもフックの起動に失敗するとコマンドを止められず、OPA がないときや決まりを評価できないときも `whyline guard` は理由を知らせるだけで実行を止めない。

9. `node_modules/@whyline/kit/ledger/schema.cue` の `#ID` に従い、種類名に `-` と 4 文字を続けて各 ID を自分で決める。
   `ledger/project.cue` の `nodes` に最初の目的（GOAL）、要求の見出し（GROUP）、要求（REQ）を手順 10 の例のように書く。
10. コマンドの形やデータの保存先が決まっていなければ、REQ を書く前に利用者に確かめる。
    REQ に確認する操作と期待する結果、確かめ方を書き、`goal` で GOAL を指す。
    GROUP の `title` に見出しを書き、`reqs` にその見出しで束ねる REQ の ID を並べる。
    例えば、メモを保存する操作を手動で確かめるなら、`ledger/project.cue` の全文は次のようになる。

    ```cue
    package ledger

    nodes: {
        "GOAL-0001": {
            kind: "Goal", title: "買い物メモを残す", status: "active"
            metric: "1 回の操作で 1 件保存できる", budget: "1 時間"
        }
        "GROUP-0002": {kind: "Group", title: "メモの追加", reqs: ["REQ-0003"]}
        "REQ-0003": {
            kind: "Req", goal: "GOAL-0001", verify: "manual"
            statement: "node src/memo.ts add 牛乳 を実行すると、memos.txt の末尾に「牛乳」を 1 行追加する"
        }
    }
    ```

    受け入れテストで確かめるなら `verify` を `"test"`、規則で確かめるなら `"rule"` にして手順 11 に進む。

11. 自動で確かめる REQ には受け入れテストか規則を用意する。受け入れテストは `acceptance/<REQ の ID>.<確かめること>.test.ts` に `node:test` で書く。
    未実装なら [whyline-change の手順 4](../whyline-change/SKILL.md) に従って実装待ちの印を付ける。
12. `mise run check` を実行し、`whyline check` が違反を報告したら `message` と `fix` を読んで対応し、再実行する。
    実装待ちのテストで `pending` と失敗の内容が表示されても、ほかの検査が通れば `mise run check` の終了コードは 0 になる。
    失敗の内容を読み、確かめたい振る舞いがまだ実装されていないためかを確認する。
13. `mise run check` が通ったら、`ledger/project.cue` の定義に加え、作成した受け入れテストや規則、実装待ちの印もコミットする。
    書いたファイルと三つの ID、検査結果を利用者に伝える。
