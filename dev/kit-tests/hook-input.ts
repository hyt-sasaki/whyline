import { closeSync, mkdtempDisposableSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// フックは入力を読まずに終わることがある。パイプで渡すと、書き込む前に終わったときに EPIPE で落ちるので、ファイルを開いて渡す。
export function openInput(text: string) {
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-hook-"));
  const file = join(dir.path, "input.json");
  writeFileSync(file, text);
  // 開いたあとは、ファイルを消しても読める。
  const fd = openSync(file, "r");
  return { fd, [Symbol.dispose]: () => closeSync(fd) };
}
