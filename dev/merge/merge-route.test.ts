import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commit, type Edits } from "../../test-support/commit.ts";
import { KIT, makeRepo, tempDir } from "../../test-support/run.ts";
import { repo } from "../github/api.ts";
import { route } from "./merge-route.ts";
import { publish } from "./review-route.ts";

test("main の CLI で 3 区分を出し直す。小さな変更でも src/、apm/、製品のテスト、.gitignore と移動元を除く", () => {
  const root = makeRepo({ "apm/notes": "移動元", "src/notes": "移動元", "dev/kit-tests/notes": "移動元", "README.md": "before" });
  for (const file of ["src", "ledger/schema.cue", "ledger/paths.cue"]) {
    cpSync(join(KIT, file), join(root, file), { recursive: true });
  }
  // workflow は判定の前に npm ci で依存を入れる。
  cpSync(join(KIT, "node_modules/unbash"), join(root, "node_modules/unbash"), { recursive: true });
  commit(root, { "package.json": '{"type":"module"}', ".gitignore": "/node_modules/\n" });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const base = git("rev-parse", "HEAD");
  const change = (edits: Edits) => {
    git("switch", "--detach", base);
    commit(root, edits);
    const head = git("rev-parse", "HEAD");
    git("switch", "main");
    return { number: 7, head };
  };
  const candidate = change({ "README.md": "after" });
  assert.deepEqual(route(candidate, root), { ...candidate, main: base });
  commit(root, { "docs/latest.md": "PR を更新せずに main が進む" });
  const main = git("rev-parse", "HEAD");
  assert.notEqual(main, base);
  assert.deepEqual(route(candidate, root), { ...candidate, main });
  const reason = (edits: Edits) => {
    const result = route(change(edits), root);
    assert.ok(typeof result === "string");
    return result;
  };
  assert.throws(() => route({ ...candidate, head: "--help" }, root), /不明/);
  assert.throws(() => route({ ...candidate, head: "c".repeat(40) }, root));
  for (const name of ["src", "apm", "dev/kit-tests"]) {
    assert.match(reason({ [name + "/notes"]: "編集" }), /管理者がマージするパス/);
    assert.match(reason({ [name + "/notes"]: null, "docs/notes": "移動元" }), /管理者がマージするパス/);
  }
  assert.match(reason({ ".gitignore": "/node_modules/\nacceptance/*.test.ts\n" }), /管理者がマージするパス/);
  const dir = tempDir("route-output");
  const ran = join(dir, "ran");
  const script = `require("node:fs").writeFileSync(${JSON.stringify(ran)}, "PR")`;
  for (const edits of [
    { "ledger/new.cue": "package ledger\n" },
    { ".github/workflows/check.yml": "name: check" },
    { "package.json": JSON.stringify({ scripts: { postinstall: `node -e '${script}'` } }) },
    { "dev/merge/auto-merge.ts": script },
  ] as Edits[]) {
    assert.match(reason(edits), /main の判定/);
  }
  const output = join(dir, "out");
  const run = (target: typeof candidate) => spawnSync(process.execPath,
    [join(KIT, "dev/merge/merge-route.ts")], {
      cwd: root, encoding: "utf8", env: { PATH: process.env.PATH, TARGET: JSON.stringify(target), GITHUB_OUTPUT: output },
    });
  const excluded = run(change({ "src/main.ts": script }));
  assert.equal(excluded.status, 0, excluded.stderr);
  assert.equal(existsSync(output), false);
  assert.equal(existsSync(ran), false);
  const good = run(candidate);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(readFileSync(output, "utf8"), `candidate=${JSON.stringify({ ...candidate, main })}\n`);
  assert.equal(git("rev-parse", "HEAD"), main);
  assert.equal(git("status", "--porcelain"), "");

  // whyline route が新しい名前を返すようになっても、候補にする PR は変わらない。
  const kitTest = change({ "dev/kit-tests/notes": "編集" });
  const answer = (name: string, target = candidate) => {
    writeFileSync(join(root, "src/main.ts"), `console.log('{"route":"${name}"}')`);
    return JSON.stringify(route(target, root));
  };
  assert.equal(answer("drift"), JSON.stringify({ ...candidate, main }));
  assert.match(answer("drift", kitTest), /管理者がマージするパス/);
  for (const name of ["diff", "summary"]) assert.match(answer(name), /main の判定/, name);
});

test("review-route のリンクは行き先の main と判定した head、PR 番号の組だけを示す", () => {
  const file = join(tempDir("route"), "out.json");
  const head = "a".repeat(40);
  writeFileSync(file, JSON.stringify({ route: "auto-merge", reasons: ["差分は 0 行"] }));
  for (const number of [7, 8]) {
    let link: string | undefined;
    publish((method, path, body) => {
      if (method === "GET") return { state: "closed" };
      assert.equal(path, "statuses/" + head);
      link = (body as { target_url?: string }).target_url;
    }, "7", head, file, { number, head });
    assert.equal(link, number === 7 ? `https://github.com/${repo}/compare/main...${head}#main-pr-7` : undefined);
  }
});
