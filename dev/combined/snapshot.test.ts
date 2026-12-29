import assert from "node:assert/strict";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mapFixture } from "../dashboard/fixture.ts";
import { repo, type Api } from "../github/api.ts";
import { snapshot } from "../github/combined.ts";
import { run } from "./main.ts";

function fixture() {
  const f = mapFixture();
  const ref = { ref: "refs/heads/main", object: { type: "commit", sha: f.project.head } };
  for (const pr of f.pulls) Object.assign(pr.head, { repo: { full_name: repo } });
  const api: Api = (method, path, body) => {
    if (method === "GET" && path === "git/ref/heads/main") return ref;
    return f.api(method, path, body);
  };
  return { ...f, api, ref };
}

test("ページと同じ 2 件の head を固定し、本文の先行 PR はマージ済みだけ外す", () => {
  const f = fixture();
  f.pulls[0].body += "\n- 先に入れる PR：#102、#103、#104、#999";
  const result = snapshot(f.api);
  assert.equal(result.main, f.project.head);
  assert.deepEqual(result.pulls, [
    { number: 101, head: f.pulls[0].head.sha, before: [102, 103, 999] },
    { number: 102, head: f.pulls[1].head.sha, before: [] },
  ]);
  assert.deepEqual(result.skipped.map(s => s.number), [103]);
});

test("fork・取得元の消えた PR・下書き・別の base では検査もレビューも取得しない", () => {
  for (const source of [{ full_name: "other/whyline" }, null]) {
    const f = fixture();
    Object.assign(f.pulls[0].head, { repo: source });
    f.pulls[1].base.ref = "topic";
    const result = snapshot((method, path, body) => {
      assert.equal(method, "GET");
      assert.ok(path === "git/ref/heads/main" || path.startsWith("pulls?"));
      return f.api(method, path, body);
    });
    assert.deepEqual(result.pulls, []);
    assert.equal(result.skipped.length, 3);
  }
});

test("検査待ち、レビュー待ち、競合中の PR を含めない", () => {
  const f = fixture();
  f.evidence.get(101)!.node.statusCheckRollup.state = "PENDING";
  f.evidence.get(102)!.reviews.length = 0;
  assert.deepEqual(snapshot(f.api).pulls, []);
  const ok = fixture();
  const result = snapshot((method, path, body) => {
    const response = ok.api(method, path, body);
    return path === "pulls/102" ? { ...response as object, mergeable: false } : response;
  });
  assert.deepEqual(result.pulls.map(p => p.number), [101]);
});

test("取得中の main や head の変更、GitHub とファイルの不正な番号や SHA を見逃さない", () => {
  const f = fixture();
  let count = 0;
  assert.throws(() => snapshot((method, path, body) => {
    if (path === "git/ref/heads/main" && count++ > 0) f.ref.object.sha = "f".repeat(40);
    return f.api(method, path, body);
  }), /main が変わり/);
  assert.throws(() => snapshot((method, path, body) => {
    if (path === "pulls/101") return { ...f.api(method, path, body) as object, head: { sha: "c".repeat(40) } };
    return f.api(method, path, body);
  }), /取得中に PR が変更/);
  f.ref.object.sha = "--help";
  assert.throws(() => snapshot(f.api), /main のコミット/);
  const duplicates = fixture();
  duplicates.pulls.push(duplicates.pulls[0]);
  assert.throws(() => snapshot(duplicates.api), /重複/);

  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-input-"));
  const file = join(dir.path, "pulls.json");
  assert.throws(() => run(file), /ENOENT/);
  writeFileSync(file, "{");
  assert.throws(() => run(file), /JSON/);
  const main = f.project.head;
  const pull = { number: 101, head: "a".repeat(40), before: [] };
  const read = (input: unknown) => {
    writeFileSync(file, JSON.stringify(input));
    return run(file);
  };
  const empty = read({ main, pulls: [] });
  assert.equal(empty.status, "empty");
  assert.equal(empty.main, main);
  assert.deepEqual(empty.skipped, []);
  assert.throws(() => read({ main: "HEAD", pulls: [] }), /main/);
  assert.throws(() => read({ main, pulls: {} }), /pulls/);
  assert.throws(() => read({ main, pulls: [pull, pull] }), /重複/);
  assert.throws(() => read({ main, pulls: [{ ...pull, head: "--help" }] }), /head/);
  for (const n of [0, -1, 1.5, "1", 2 ** 53]) {
    assert.throws(() => read({ main, pulls: [{ ...pull, number: n }] }), /番号/);
    assert.throws(() => read({ main, pulls: [{ ...pull, before: [n] }] }), /before/);
  }
  for (const before of [undefined, null, "102", 102]) {
    assert.throws(() => read({ main, pulls: [{ ...pull, before }] }), /before/);
  }
});
