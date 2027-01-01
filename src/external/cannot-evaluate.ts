/**
 * 評価できないときに投げる。起きたこと（happened）と、次にすること（next）の両方を渡さないと、型検査で落ちる。
 * next には、実行するコマンド、直すファイル、付ける引数のどれかを書く（SPEC-fxz3）。
 */
export class CannotEvaluate extends Error {
  constructor(happened: string, next: string, options?: ErrorOptions) {
    super(`${happened}\n次にすること：${next}`, options);
  }
}

/** ツールを起動できなかったとき。見つからないときだけ、入れ方が分かる。 */
export function cannotStart(tool: "cue" | "git", error: unknown): unknown {
  if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return error;
  return new CannotEvaluate(`${tool} が見つかりません。`, tool === "git"
    ? "git を入れて、git --version が動くことを確かめてください。"
    : `mise install を実行し、mise exec -- を付けて同じコマンドを実行してください。mise を使わないなら、${tool} を PATH に入れてください。`, { cause: error });
}
