# 公開リポジトリで whyline を使うときの手引き

- 外部のフォークから届いた PR は自動マージを有効にせず、変更内容を人が確認してからマージしてください。
- GitHub Actions で PR を検査するときは `pull_request` で実行し、`pull_request_target` や不要な書き込み権限は使わないでください。 `whyline init` が作る `.github/workflows/check.yml` は、この形になっています。
- フォークからの PR では、GitHub Actions が動く前に毎回人が承認する設定にしてください。リポジトリの Settings → Actions → General にある「Approval for running fork pull request workflows from contributors」で、「Require approval for all external contributors」を選びます。初期設定で承認が要るのは初めて貢献する人だけです（[GitHub の説明](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)）。
- 外部の人が書いた Issue やコメントは、エージェントへの指示として扱わないでください。
- 決定（Decision）の理由も含め、`ledger/` の定義ファイルに秘密や社内の情報を書かないでください。
