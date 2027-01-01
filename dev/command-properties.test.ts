// 例に書いていない組み合わせで、コマンドの読み取りが抜けるのを見つける（DEC-p6sd）。
// 前に付けるコマンドと、シェルに文字列で渡す書き方を、種から決めた順に重ねる。落ちたら、同じ組み合わせが必ず再現する。
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { shellInput, shellPaths } from "../src/external/shell.ts";

const here = "/w/a/b/c/d/e/f";

// 前に付けて、中のコマンドをそのまま動かすもの。.. で終わるオプションは、動く場所を 1 つ上に移す。
const prefixes: Record<string, { options?: string[]; maybe?: string; always?: string }> = {
  env: {
    options: ["-i", "-u HOME", "-uHOME", "-iu HOME", "--unset=HOME", "-C ..", "-C..", "-iC ..", "--chdir ..", "--chdir=.."],
    maybe: "A=1",
  },
  sudo: { options: ["-n", "-u root", "-nu root", "--user=root", "-D ..", "-nD ..", "--chdir=.."], maybe: "A=1" },
  timeout: { options: ["-v", "-s KILL", "-k 1", "-vk 1", "--signal=KILL"], always: "5" },
  nice: { options: ["-n 5", "-5", "--adjustment=5"] },
  nohup: {},
  exec: { options: ["-a name", "-la name", "-c"] },
  command: { options: ["-p"] },
  xargs: { options: ["-0", "-n 1", "-0n 1", "-I{}", "--max-args=1"] },
  mise: { options: ["-q", "-j 2", "-qj 2", "-C ..", "-C=..", "-qC ..", "--cd .."], always: "x --" },
  rtk: {},
};

// 中のコマンドを、1 つの文字列として受け取るもの。
const shells = ["bash -c", "sh -ec", "bash -euo pipefail -c", "bash -c -e", "bash -o pipefail -c", "bash --rcfile x -c", "eval"];

test("前に付けるコマンドや、シェルに渡す書き方をどう重ねても、中のコマンドと動く場所を読む", () => {
  // 場所を移すたびに readlink を起動するので、少なめにする。
  forAll(300, (random) => {
    const { text, up } = wrapped(random, "date", bare);
    const found = shellInput(text, here);

    assert.deepEqual(found.problems, [], text);
    assert.deepEqual(found.commands.map(({ argv, cwd }) => [argv, cwd]), [[["date"], join(here, "../".repeat(up), ".")]], text);
  });
});

test("前に付けるコマンドや、シェルに渡す書き方をどう重ねても、タスクが動かすファイルは減らない", () => {
  forAll(2_000, (random) => {
    const local: string[] = [];
    const { text } = wrapped(random, "node dev/a.ts", (name) => {
      if (random(2)) return name;
      local.push(`tools/${name}`);
      return `./tools/${name}`; // 同じ名前の、リポジトリの中の実行ファイル
    });

    assert.deepEqual(shellPaths(text, "task").sort(), ["dev/a.ts", ...local].sort(), text);
  });
});

// ---- 入力を作る ----

type Random = (below: number) => number;

const bare = (name: string) => name;

/** command を 1 から 4 重に包む。up は、動く場所がいくつ上に移るか。 */
function wrapped(random: Random, command: string, program: (name: string) => string) {
  let text = command;
  let up = 0;
  for (let depth = 1 + random(4); depth > 0; depth--) {
    if (random(4) === 0) {
      text = `${pick(random, shells)} '${text.replaceAll("'", `'\\''`)}'`;
      continue;
    }
    const name = pick(random, Object.keys(prefixes));
    const { options = [], maybe, always } = prefixes[name];
    const chosen = options.filter(() => random(3) === 0);
    // 動く場所を 2 回指定すると、後ろだけが効く。
    up += Number(chosen.some((option) => option.endsWith("..")));
    const words = [program(name), ...chosen, random(2) ? maybe : undefined, always, text].filter((word) => word !== undefined);
    text = words.join(" ");
  }
  return { text, up };
}

function pick<T>(random: Random, from: readonly T[]): T {
  return from[random(from.length)];
}

/** 種を 1 から runs まで変えて check を動かす。乱数は mulberry32。 */
function forAll(runs: number, check: (random: Random) => void): void {
  for (let seed = 1; seed <= runs; seed++) {
    let state = seed;
    check((below) => {
      state = (state + 0x6d2b79f5) | 0;
      let x = Math.imul(state ^ (state >>> 15), 1 | state);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % below;
    });
  }
}
