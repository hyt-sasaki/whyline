import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("飛ばしたテストがあれば名前を出して落とし、なければ通す", () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-skipped-"));
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  function run(source: string) {
    const file = join(dir.path, "a.test.ts");
    writeFileSync(file, `import { describe, test } from "node:test";\n${source}`);
    const { status, stderr } = spawnSync(process.execPath, [
      "--test", `--test-reporter=${import.meta.resolve("./no-skipped-tests.ts")}`, "--test-reporter-destination=stderr", file,
    ], { env, encoding: "utf8" });
    return { status, names: [...stderr.matchAll(/^テスト「(.+)」が (skip|todo) になっています/gm)].map(([, name, result]) => `${name}:${result}`) };
  }

  assert.deepEqual(run(`
    test.skip("a", () => {});
    test("b", t => t.skip());
    test.todo("c");
    test("d", { todo: true }, () => { throw new Error(); });
    describe.skip("e", () => { test("中", () => {}); });
    describe("f", () => { test("g", { skip: "理由" }, () => {}); });
  `), { status: 1, names: ["a:skip", "b:skip", "c:todo", "d:todo", "e:skip", "g:skip"] });
  assert.deepEqual(run('test("skip と todo を名前に含む", () => {});'), { status: 0, names: [] });
});
