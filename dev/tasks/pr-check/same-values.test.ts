import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRepo } from "./output-diff.ts";
import { unansweredPairs } from "./same-values.ts";

const options = '["--allow-child-process", "--disable-warning=PERM0002"]';
const message = "計画を取得できませんでした。もう一度試してください。";

test("書き写して増えた値だけを組ごとに並べ、移しただけの値、読む形にした値、わざと別々に書く組は出さない", () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), "whyline-same-values-"));
  const root = join(tmp.path, "repo");
  const common = 'export const common = "a common phrase";\n';
  createRepo(root, {
    base: {
      "src/kernel/permissions.json": options,
      "dev/kit-tests/apm.test.ts": 'const name = "sample-kit.tgz";\n',
      "dev/before.ts": `export const moved = "${message}";\nexport const rest = 1;\n`,
      "dev/reader.json": `{"message": "${message}"}`,
      "src/value.ts": 'export const value = "one shared sentence";\n',
      "src/only.ts": 'run("--single-option"); // REQ-0001\nconst word = "Single-Word";\nconst id = "GROUP-ab12";\nconst deep = require("pkg/deep-entry");\n',
      "src/c1.ts": common, "src/c2.ts": common, "src/c3.ts": common, "src/c4.ts": common,
      "acceptance/a.test.ts": 'const report = "reports/final-summary";\n',
      "src/x.ts": 'export const x = "already in two files";\n',
      "src/y.ts": 'export const y = "already in two files";\n',
      "src/pair.ts": 'export const path = "config/pair-value";\n',
    },
    change: {
      "dev/tasks/agents/hooks.cue": `args: ${options}\n`,
      ".github/workflows/release.yml": "run: npm pack && mv *.tgz sample-kit.tgz\n",
      "dev/before.ts": "export const rest = 1;\n",
      "dev/after.ts": `export const moved = "${message}";\n`,
      "src/reader.ts": 'import { value } from "./value.ts";\nexport const shown = value;\n',
      "src/noise.ts": 'run("--single-option"); // REQ-0001\nconst word = "Single-Word";\nconst id = "GROUP-ab12";\nconst deep = require("pkg/deep-entry");\nconst file = "src/value.ts";\n',
      "src/c5.ts": common,
      "src/shown.ts": 'export const report = "reports/final-summary";\n',
      "src/x.ts": 'export const x = "already in two files";\nexport const more = 1;\n',
      "src/z.ts": 'export const z = "already in two files";\n',
      "src/pair.test.ts": 'const path = "config/pair-value";\n',
    },
  });
  const { status, stdout, stderr } = spawnSync(process.execPath,
    [join(import.meta.dirname, "same-values.ts"), "origin/main", "HEAD"], { cwd: root, encoding: "utf8", timeout: 30_000 });
  assert.equal(status, 0, stderr);
  assert.equal(stdout, `dev/tasks/agents/hooks.cue と src/kernel/permissions.json
  --allow-child-process
  --disable-warning=PERM0002
.github/workflows/release.yml と dev/kit-tests/apm.test.ts
  sample-kit.tgz
src/x.ts と src/z.ts
  already in two files
src/y.ts と src/z.ts
  already in two files
同じ値を書いたファイルの組：4 件
`);
});

test("答えは、折りたたみの同じ 1 項目に、2 つのパスと、中身のある「結合：」か「関係ない：」があるときだけ認める", () => {
  const pair = { files: ["dev/a.ts", "src/b.json"] as [string, string], values: ["x"] };
  const details = (...items: string[]) =>
    `<details><summary>同じ値を書いた場所</summary><ul>${items.map(item => `<li>${item}</li>`).join("\n")}</ul></details>`;
  const paths = "<code>dev/a.ts</code> と <code>src/b.json</code>";
  const reason = "<b>関係ない：</b>別のコマンドの設定";
  for (const [html, answered] of [
    [details(`${paths}<br><b>結合：</b>②`), true],
    [details("別の組", `<code>src/b.json</code> と <code>dev/a.ts</code> ${reason}`), true],
    [`<details><summary>補足</summary>${details(`${paths} ${reason}`)}</details>`, true],
    [details("別の組").replace("</ul>", `</ul><details><summary>続き</summary><ul><li>${paths} ${reason}</li></ul></details>`), true],
    [details("<details><summary>別の組</summary></details>", `${paths} ${reason}`), true],
    [`<details><summary>補足</summary>${details("別の組")}<ul><li>${paths} ${reason}</li></ul></details>`, false],
    ["", false],
    [details(`${paths} 結合：`), false],
    [details(`${paths} <b>関係ない：</b> 。`), false],
    [details(`${paths} 結合：関係ない：`), false],
    [details(`${paths} 同じ値です`), false],
    [details(`関係ない：${paths}`), false],
    [details(paths, reason), false],
    [details(`<code>dev/a.ts</code> ${reason}`), false],
    [details(`<code>dev/a.ts</code> と <code>src/c.json</code> ${reason}`), false],
    [details(`<code>dev/a.tsx</code> と <code>src/b.json</code> ${reason}`), false],
    [details(`<code>dev/a.ts</code> と <code>old/src/b.json</code> ${reason}`), false],
    [details(`${paths} ${reason}`).replace("同じ値を書いた場所", "実行したコマンドと出力"), false],
    [`<ul><li>${paths} ${reason}</li></ul>`, false],
    [`<!-- ${details(`${paths} ${reason}`)} -->`, false],
  ] as const) {
    assert.deepEqual(unansweredPairs(html, [pair]), answered ? [] : [pair], html);
  }
  const sample = readFileSync(join(import.meta.dirname, "../../../.apm/skills/issue-pr-artifacts/references/explainer.html"), "utf8");
  assert.deepEqual(unansweredPairs(sample, [{ files: ["dev/tasks/pr-check/body-check.test.ts", "package.json"], values: ["dist/main.js"] }]), [],
    "スキルのサンプルの答えを、検査が認める形にそろえてください");
});
