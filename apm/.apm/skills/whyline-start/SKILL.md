---
name: whyline-start
description: 新しいプロジェクトで目的と制約を聞き取り、whyline を導入して最初の GOAL・GROUP・REQ を検査するときに使う。
---

# 新しいプロジェクトで最初の定義を検査する

1. 誰のために何を実現したいか、達成の目安、予算（かけてよい時間や費用）、制約と譲れない点を利用者に聞く。最初に確かめる振る舞いを決める。
2. 公開する場合は[公開リポジトリで使うときの手引き](https://github.com/hyt-sasaki/whyline/blob/9516b328ef05309c8aae3730ba9d509d5493cfd6/docs/public-repositories.md)を利用者と確認する。
3. 新しいプロジェクトのルートで作業し、まだ Git リポジトリでなければ `git init -b main` を実行する。
   手順 4 以降は `mise` コマンドが必要になる。なければ[公式の手順](https://mise.jdx.dev/getting-started.html)で入れる。
   APM は mise が用意するので、別に入れる必要はない。
4. 新しいプロジェクトの `apm.yml` に `hyt-sasaki/whyline/apm#<タグ>` があり、そのタグのスキルとフックをすでに入れていれば、手順 5 に進む。
   まだなら、whyline の GitHub Release から使うタグを選び、`<タグ>` を先頭の `v` を含むタグ名に置き換える。
   GitHub で `hyt-sasaki/whyline` の同じタグを開き、`src/template/mise.toml` の `[tools]` で `"github:microsoft/apm"` の値を確認する。
   `<バージョン>` をその値から引用符を除いたものに置き換え、次の 1 行を実行する。

   ```sh
   mise exec "github:microsoft/apm@<バージョン>" -- apm install "hyt-sasaki/whyline/apm#<タグ>" --target claude,codex
   ```

   `Hook script not found for package 'apm'` が 2 行出ても、`apm install` が成功していれば手順 5 に進んでよい。
   同じ 2 行は `mise run check` でも出るが、検査が通っていれば直さなくてよい。
5. CLI を入れる前に、プロジェクトのルートにある `.npmrc` を開く。
   `.npmrc` がなければ作成する。
   既存の行はそのまま残し、次の行がなければ末尾に追加する。

   ```ini
   allow-remote=root
   ```

   この設定で、npm 12 でも `package.json` に直接指定した URL から CLI を取得できる。
   URL の `<タグ>` には、新しいプロジェクトの `apm.yml` で `hyt-sasaki/whyline/apm#` の後にあるタグ名をそのまま使う。
   GitHub で `hyt-sasaki/whyline` の同じタグを開き、`src/template/mise.toml` の `node` の値を確認する。`@types/node` は Node.js と同じメジャーバージョンを選ぶ。
   例えば Node.js 24 と npm が PATH にあれば、`npm install --save-dev "https://github.com/hyt-sasaki/whyline/releases/download/<タグ>/whyline-kit.tgz" typescript @types/node@24` で `@whyline/kit` の CLI と型検査に必要なパッケージを入れる。
   `node` か `npm` が見つからないか、`node --version` が先ほど確認したメジャーバージョンより古い場合は、上の `npm install`、手順 6 の `npm pkg set`、手順 7 の `./node_modules/.bin/whyline init` の前に `mise exec "node@<Node.js のバージョン>" --` を付ける。
   `<Node.js のバージョン>` には先ほど確認した `node` の値を引用符なしで使う。
   古い npm では、`allow-remote` が不明な設定だという警告が出ることがある。
   `npm install` が成功したら、この警告が出ても手順 6 に進んでよい。
6. 受け入れテストで `import.meta` を使えるように、インストール後に `npm pkg set type=module` を実行する。
   `package.json` に `"type": "commonjs"` があっても、このコマンドで `"type": "module"` に書き換わる。
7. GitHub Actions 用の設定を作る場合は `./node_modules/.bin/whyline init` を、作らない場合は `./node_modules/.bin/whyline init --ci none` を実行する。
   `whyline init` は質問しない。生成された `mise.toml` の内容を確認してから `mise trust` を実行する。

   `--ci` を省くか `--ci github` を指定すると、`.github/workflows/check.yml` がなければ作成する。作成したファイルには、GitHub Actions で PR ごとに `mise run ci` を実行する設定が入っている。
   `--ci none` ではこのファイルを作成せず、すでにあればそのまま残す。自分の CI から `mise run ci` を呼ぶ。
   `mise run ci` は `mise run check` が通ったときだけレビューの区分と理由を出力する。生成した GitHub Actions の設定では、この出力が実行結果の要約に載る。

   推奨の四つ（強制 push、`git reset --hard`、`git clean`、作業フォルダーの外の `rm -rf`）のうち、実行前に止めたいものを利用者に聞く（複数可、なしでもよい）。
   `git push --force-with-lease` と `git clean -n` は許すが、最後のルールを選ぶと作業フォルダーの外にある `/tmp` のファイルを消す `rm -rf` も止める。
   何も選ばなければ `policy/` を作らず、ルールを評価する OPA も追加しない。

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

8. 次の準備をする。まだコミットがなければ、準備が終わったら、定義を書く前に最初のコミットを作る。コミットがないと `whyline check` は比較元が見つからず止まる。

   `.gitignore` に `node_modules/` を追加する。

   AI エージェントが守る約束を `AGENTS.md` に入れる。

   `apm.yml` に次の設定を足す。`compilation` がすでにあれば、その中に足す。

   ```yaml
   compilation:
     agents_md:
       mode: managed_section
   ```

   `AGENTS.md` がすでにあれば、既存の行は変えず、次の2行を末尾に足す。すでにあれば足さない。

   ```markdown
   <!-- apm:start -->
   <!-- apm:end -->
   ```

   自分で書いた `CLAUDE.md` があり、`@AGENTS.md` の行がなければ足す。Claude Code は、`CLAUDE.md` があると `AGENTS.md` を直接は読まない。

   `mise exec -- apm compile`、`mise exec -- apm install` の順に実行する。`AGENTS.md` の2行の間に約束が入り、`.claude/rules/whyline.md` がないことを確かめる。

   whyline のタグを上げたときは、`apm install` のあとに、この2つをもう一度実行する。実行しないと、`AGENTS.md` の約束が古いまま残る。

   すでにコミットがあれば、比較元の `origin/main` または `main` を確認する。
   `whyline guard` は `origin/main`（なければ `main`）の `policy/` を読むので、止めたい操作を選んだ場合は `policy/shell.rego`（分類は `check`）も最初のコミットに含める。
   最初のコミットを作る前に、`git status --short --untracked-files=all` でファイルの一覧を確認する。
   `AGENTS.md`、`CLAUDE.md`、`apm.yml`、`apm.lock.yaml`、`.npmrc`、`package.json`、`package-lock.json` が一覧にあることを確認する。
   `.npmrc` は `allow-remote=root` があり、認証情報が入っていないことを確かめて、最初のコミットに含める。
   この設定がないと、複製先で npm 12 の `npm ci` が `EALLOWREMOTE` で止まる。
   手順 7 で `.github/workflows/check.yml` を作成した場合は、このファイルが一覧にあることを確認する。コミットに含めないと、GitHub Actions で PR ごとの検査が実行されない。
   一覧に出たすべてのファイルを `main` の最初のコミットに含める。
   コミットしたら `mise exec -- ./node_modules/.bin/whyline check` を実行し、分類のないファイルが報告されたら `fix` に従って `ledger/paths.cue` を直す。

   Claude Code と Codex の `PreToolUse` フックは、コマンドのルール（`policy/`）を選ばなくても、`src/` だけを変えたブランチで `policy/` を編集しようとすると止める。
   Codex ではプロジェクトを信頼して開き直し、`/hooks` で `.codex/hooks.json` の `Bash` と `apply_patch` の起動コマンドを確認してから、それぞれを信頼する。
   Codex は信頼していないフックを実行しないので、更新で内容が変わったらもう一度確認する。
   どちらのエージェントもフックの起動に失敗するとコマンドを止められず、OPA がないときやルールを評価できないときも `whyline guard` は理由を知らせるだけで実行を止めない。

9. `node_modules/@whyline/kit/ledger/schema.cue` の `#ID` に従い、種類名に `-` と 4 文字を続けて各 ID を自分で決める。
   `ledger/project.cue` の `nodes` に最初の目的（GOAL）、要求の見出し（GROUP）、要求（REQ）、要求を足す理由（Decision）を手順 10 の例のように書く。
10. コマンドの形やデータの保存先が決まっていなければ、REQ を書く前に利用者に確かめる。
    REQ に確認する操作と期待する結果、確かめ方を書き、`goal` で GOAL を指す。
    GROUP の `title` に見出しを書き、`reqs` にその見出しで束ねる REQ の ID を並べる。
    Decision の `why` に REQ を足す理由を書き、`depends_on` に REQ の ID を並べる。REQ には、理由を書いた Decision が 1 件以上要る。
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
        "DEC-0004": {
            kind: "Decision", title: "メモはコマンドで追加する", status: "agreed", reversibility: "easy"
            why: "作業の手を止めずに、思いついた物をすぐ書き留めたいため", depends_on: ["REQ-0003"]
        }
    }
    ```

    受け入れテストで確かめるなら `verify` を `"test"` にして手順 11 に進む。

11. 自動で確かめる REQ には受け入れテストを用意する。受け入れテストは `acceptance/<REQ の ID>.<確かめること>.test.ts` に `node:test` で書く。
    未実装なら [whyline-change の手順 4](../whyline-change/SKILL.md) に従って実装待ちの印を付ける。
12. `mise run check` を実行し、`whyline check` が違反を報告したら `message` と `fix` を読んで対応し、再実行する。
    実装待ちのテストで `pending` と失敗の内容が表示されても、ほかの検査が通れば `mise run check` の終了コードは 0 になる。
    失敗の内容を読み、確かめたい振る舞いがまだ実装されていないためかを確認する。
13. `mise run check` が通ったら、`ledger/project.cue` の定義に加え、作成した受け入れテストや実装待ちの印もコミットする。
    書いたファイルと四つの ID、検査結果を利用者に伝える。
