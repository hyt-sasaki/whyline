import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { launchOptions } from "../../apm/.apm/skills/whyline-explainer/scripts/browser.ts";

const scripts = join(import.meta.dirname, "../../apm/.apm/skills/whyline-explainer/scripts");
type Package = { dependencies: Record<string, string>; devDependencies?: Record<string, string> };
const filesIn = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).sort((a, b) => a.localeCompare(b));
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Package;

test("解説のコマンドが使う部品は、whyline の package.json と同じバージョンで、lock にハッシュがある", () => {
  const { dependencies } = read(join(scripts, "package.json"));
  const own = read(join(import.meta.dirname, "../../package.json"));
  const lock = JSON.parse(readFileSync(join(scripts, "package-lock.json"), "utf8")) as { packages: Record<string, { version: string; integrity?: string }> };
  for (const [name, version] of Object.entries(dependencies)) {
    assert.equal(version, { ...own.devDependencies, ...own.dependencies }[name], `${name} のバージョンを、package.json と scripts/ の両方でそろえてください`);
  }
  const { "": root, ...parts } = lock.packages;
  assert.deepEqual((root as unknown as Package).dependencies, dependencies);
  for (const [name, { integrity }] of Object.entries(parts)) assert.ok(integrity, name);
});

test("ブラウザーの保護を切るのは、root で、EXPLAINER_ALLOW_UNSANDBOXED が 1 のときだけ", () => {
  for (const value of [undefined, "", "0", "true", "1 "]) {
    assert.throws(() => launchOptions(0, { EXPLAINER_ALLOW_UNSANDBOXED: value }), /EXPLAINER_ALLOW_UNSANDBOXED=1/);
  }
  const allowed = { EXPLAINER_ALLOW_UNSANDBOXED: "1" };
  assert.equal(launchOptions(0, allowed).chromiumSandbox, false);
  for (const uid of [1000, undefined]) {
    for (const env of [{}, allowed]) assert.equal(launchOptions(uid, env).chromiumSandbox, true);
  }
});

/** 呼び出しファイルは本物のまま、使う部品と commands.ts を小さなものに替えたリポジトリ。published なら、部品は npm にしかない。 */
function repository(t: TestContext, published = false) {
  const dir = mkdtempSync(join(tmpdir(), "whyline-explainer-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo");
  const source = join(repo, ".claude/skills/whyline-explainer/scripts");
  mkdirSync(source, { recursive: true });
  cpSync(join(scripts, "explainer.ts"), join(source, "explainer.ts"));
  mkdirSync(join(dir, "part"));
  writeFileSync(join(dir, "part/package.json"), '{"name":"part","version":"1.0.0","type":"module","exports":{".":"./index.js","./package.json":"./package.json"}}');
  writeFileSync(join(dir, "part/index.js"), 'export default "部品";');
  writeFileSync(join(source, "commands.ts"), `import part from "part";
export async function run(args: string[]) {
  console.log(JSON.stringify({ part, args, cwd: process.cwd(), from: import.meta.dirname }));
  return 1;
}
`);
  const dependencies = { part: published ? "1.0.0" : `file:${join(dir, "part")}` };
  writeFileSync(join(source, "package.json"), JSON.stringify({ type: "module", dependencies }));
  // 部品の場所は、用意する先（cache/whyline-explainer/<ハッシュ>/）から見た相対パスで書く。
  const packages = published
    ? { "node_modules/part": { version: "1.0.0", resolved: "https://registry.npmjs.org/part/-/part-1.0.0.tgz" } }
    : { "../../../part": { version: "1.0.0" }, "node_modules/part": { resolved: "../../../part", link: true } };
  writeFileSync(join(source, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies }, ...packages } }));
  const env = { ...process.env, HOME: dir, XDG_CACHE_HOME: join(dir, "cache"), npm_config_offline: "true", npm_config_cache: join(dir, "npm") };
  function explainer(skills = ".claude", extra = {}) {
    const { status, stdout, error } = spawnSync(process.execPath, [join(repo, skills, "skills/whyline-explainer/scripts/explainer.ts"), "check", "a.html"], {
      cwd: repo, env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000,
    });
    assert.ifError(error);
    return { status, output: JSON.parse(stdout) as { part: string; args: string[]; cwd: string; from: string; error?: string } };
  }
  return { dir, repo, source, explainer, cache: join(dir, "cache/whyline-explainer") };
}

test("初めて動かすと部品をリポジトリの外に用意し、2 回目からは npm を使わず、もう一方のエージェントのスキルからも同じものを使う", (t) => {
  const { repo, explainer, cache } = repository(t);
  cpSync(join(repo, ".claude"), join(repo, ".agents"), { recursive: true });
  const before = filesIn(repo);

  const first = explainer();
  assert.equal(first.status, 1, first.output.error);
  const [folder, ...others] = readdirSync(cache);
  assert.deepEqual(others, []);
  assert.deepEqual(first.output, { part: "部品", args: ["check", "a.html"], cwd: repo, from: join(cache, folder) });
  assert.deepEqual(explainer(".agents", { PATH: dirname(process.execPath) + "/none" }).output, first.output);
  assert.deepEqual(readdirSync(cache), [folder]);
  assert.deepEqual(filesIn(repo), before);
});

test("用意したフォルダーから部品やファイルが消えていれば用意し直し、XDG_CACHE_HOME が相対パスならリポジトリの中に作らない", (t) => {
  const { dir, repo, explainer, cache } = repository(t);
  const { output: { from } } = explainer();
  for (const lost of ["node_modules", "commands.ts"]) {
    rmSync(join(from, lost), { recursive: true });
    assert.equal(explainer().output.from, from, lost);
    assert.equal(readdirSync(cache).length, 1);
  }
  const before = filesIn(repo);
  const { output } = explainer(".claude", { XDG_CACHE_HOME: "cache" });
  assert.equal(dirname(output.from), join(dir, ".cache/whyline-explainer"));
  assert.deepEqual(filesIn(repo), before);
});

test("同じバージョンの部品が手元にあれば写さずに動かす。違うバージョンなら npm に取りに行き、取れないと理由を出して終了コード 2 で止まり、作りかけを残さない", (t) => {
  const { dir, repo, source, explainer, cache } = repository(t, true);
  const part = join(repo, "node_modules/part");
  cpSync(join(dir, "part"), part, { recursive: true });
  assert.equal(explainer().output.from, source);

  writeFileSync(join(part, "package.json"), readFileSync(join(part, "package.json"), "utf8").replace("1.0.0", "1.0.1"));
  const { status, output } = explainer();
  assert.equal(status, 2);
  assert.match(output.error ?? "", /部品を npm から取れませんでした。通信できる環境で/);
  assert.deepEqual(readdirSync(cache), []);
});
