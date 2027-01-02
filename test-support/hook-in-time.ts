/**
 * 編集のあとのフックを、時間に間に合って答えるまで動かし直す。late は、間に合わなかったときにフックが出す文。
 * `whyline test` は多くのファイルを同時に動かすので、混んでいるだけで、フックが間に合わないことがある。
 * 何を答えるかを調べるテストで使う。何秒で答えるかは、週次の点検が acceptance/edit-hook-time.ts を 1 つだけで動かして調べる。
 */
export function inTime<T extends { stderr: string }>(late: string, runHook: () => T): T {
  const giveUp = performance.now() + 30_000;
  let answer = runHook();
  while (answer.stderr.includes(late) && performance.now() < giveUp) answer = runHook();
  return answer;
}
