import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { parseSync, Visitor } from "oxc-parser";
import oxlint from "../../../oxlint.config.ts";
import { git, gitOutput } from "./git.ts";
import { eitherExternal, names, noNetwork as network, partners, useExternal } from "./partners.ts";

function targets(paths: string[]): string[] {
  const files = paths.filter(file => file &&
    !file.startsWith(".agents/") && !file.startsWith(".claude/") &&
    !(file.startsWith("dev/") && file.endsWith(".test.ts")) &&
    !/\.(?:md|markdown)$/i.test(file) && !/(?:^|\/)mise\.lock$/.test(file));
  assert.ok(files.length, "外部の相手を検査するファイルがありません。git ls-files と除外条件を確認してください。");
  return files;
}

const workflow = "workflow の env で一般の名前に移して渡す（例：CHECK_BASE）";
const dev = "dev/modules/github/ の関数を使う。なければ足す";
const product = "製品は GitHub を直接知らない。読み出し先は差し替えられる形にする（DEC-m3kv）";

function fix(file: string, name?: string) {
  if (name === "GitHub") return file === "mise.toml" ? workflow : file.startsWith("dev/") ? dev : product;
  if (name === "GitHub Pages") return network;
  const side = file.match(/^(src|dev)\//)?.[0];
  const gateway = side ? (side === "dev/" ? "dev/modules/external/" : side + "external/") : eitherExternal;
  return useExternal(gateway);
}

// コメントと正規表現内の見本を除く。位置は元の文字列のままにする。
function code(file: string, source: string) {
  const blank = (s: string) => s.replace(/[^\r\n]/g, " ");
  if (!/\.[cm]?[jt]sx?$/i.test(file)) {
    return source.replace(/"[^"\n]*"|'[^'\n]*'|(?:^|[ \t])(?:#|\/\/).*$/gm,
      s => /^["']/.test(s) ? s : blank(s));
  }
  const { comments, program } = parseSync(file, source);
  const ranges: { start: number; end: number }[] = [...comments];
  new Visitor({ Literal(node) { if ("regex" in node) ranges.push(node); } }).visit(program);
  let text = "";
  let at = 0;
  for (const { start, end } of ranges.sort((a, b) => a.start - b.start)) {
    text += source.slice(at, start) + blank(source.slice(start, end));
    at = end;
  }
  return text + source.slice(at);
}

// 起動するコマンドの先頭の名前を調べる。変数や連結で作った名前はレビューで見る。
const commands = /(?:\b(promisify\s*\(\s*execFile\s*\)|[\w$]+)\s*\(|(?<![=!<>])=)\s*(["'`])([./]*[\w+-][\w+./-]*)(?=\2|\s)/g;
const launcher = /^(?:(?:exec(?:File)?|spawn)(?:Sync)?|run|promisify\s*\(\s*execFile\s*\))$/;
const aliases = /\b(?:exec(?:File)?|spawn)(?:Sync)?\s*(?:\bas\s+|:\s*)([\w$]+)/g;
const requests = /\b(?:fetch|WebSocket|EventSource|XMLHttpRequest)\s*\(/g;

function covers(place: string, file: string) {
  return place.endsWith("/") ? file.startsWith(place) : file === place;
}

function inspect(file: string, source: string, list = partners) {
  const text = code(file, source);
  const errors: string[] = [];
  const found = (index: number, value: string, advice: string) => {
    const lines = source.slice(0, index).split(/\r\n?|\n/);
    errors.push(`${file}:${lines.length}:${lines.at(-1)!.length + 1}: ${value}: ${advice}`);
  };
  const acceptance = /^(?:acceptance|test-support)\//.test(file);
  const external = /^(?:src|dev\/modules)\/external\//.test(file);
  for (const [name, pattern] of Object.entries(names)) {
    if (acceptance && name !== "GitHub") continue;
    if (external && name !== "GitHub" && name !== "GitHub Pages") continue;
    if (list.find(p => p.name === name)?.places.some(path => covers(path, file))) continue;
    // GitHub 専用の名前は従来どおり元の文面を調べる。
    const input = name === "GitHub" ? source : text;
    for (const match of input.matchAll(pattern)) found(match.index, match[0], fix(file, name));
  }
  if (acceptance) return errors;
  for (const match of text.matchAll(requests)) {
    const arg = text.slice(match.index + match[0].length).trimStart();
    // API の URL は上の GitHub の判定で扱う。
    if (/^["'`]https:\/\/api\.github\.com\//.test(arg)) continue;
    found(match.index, match[0].split(/[\s(]/)[0], network);
  }
  if (external) return errors;
  const launchers = new Set([...text.matchAll(aliases)].map(match => match[1]));
  for (const match of text.matchAll(commands)) {
    const [, call = "", quote, command] = match;
    if (call === "require" || call === "import" || command === "gh") continue;
    const partner = list.find(p => p.commands?.includes(command));
    // 起動だと断定できないときは一覧にある名前を文字列全体と照合し、説明文と区別する。
    if (!launcher.test(call) && !launchers.has(call) && (!partner || text[match.index + match[0].length] !== quote)) continue;
    if (partner?.places.some(path => covers(path, file))) continue;
    found(match.index + match[0].lastIndexOf(command), command, fix(file));
  }
  return errors;
}

test("外部の相手を external/ と例外の場所だけで扱い、GitHub と通信は別に調べる", () => {
  const tracked = gitOutput(["ls-files", "-z"], { timeout: 15_000 });
  const files = targets(tracked.split("\0"));
  const errors = files.flatMap(file => inspect(file, readFileSync(file, "utf8")));
  if (errors.length) assert.fail(errors.join("\n"));
});

test("変数、コマンド、API とパッケージを場所と直し方つきで示す", () => {
  for (const [file, source, found, fix] of [
    ["mise.toml", '${GITHUB_BASE_REF:+--base "origin/$GITHUB_BASE_REF"}', "GITHUB_BASE_REF", workflow],
    ["src/read.ts", "process.env.GITHUB_BASE_REF", "GITHUB_BASE_REF", product],
    ["src/read.ts", "const { GITHUB_HEAD_REF } = process.env", "GITHUB_HEAD_REF", product],
    ["src/run.ts", 'execFileSync("gh", args)', '"gh"', product],
    ["src/read.ts", 'fetch("https://api.github.com/repos/a/b")', "api.github.com", product],
    ["src/read.ts", 'import { Octokit } from "@octokit/rest"', "@octokit/rest", product],
    ["apm/.apm/hooks/session-start.mts", 'execSync("gh pr view")', "gh pr", product],
    ["src/template/mise.toml", 'run = "gh issue list"', "gh issue", product],
    ["acceptance/run.test.ts", '"gh"', '"gh"', product],
    ["src/external/new.ts", "process.env.GITHUB_TOKEN", "GITHUB_TOKEN", product],
    ["dev/modules/external/new.ts", 'fetch("https://api.github.com/repos/a/b")', "api.github.com", dev],
    ["src/template/example.yml", "GITHUB_TOKEN", "GITHUB_TOKEN", product],
    ["dev/new.ts", "process.env.GH_TOKEN", "GH_TOKEN", dev],
    ["dev/new.ts", "// GH_TOKEN", "GH_TOKEN", dev],
    ["dev/new.ts", 'import core from "@actions/core"', "@actions/core", dev],
  ]) {
    assert.deepEqual(targets([file]), [file]);
    const matches = [...source.matchAll(new RegExp(RegExp.escape(found), "g"))];
    assert.ok(matches.length);
    assert.deepEqual(inspect(file, "\n" + source), matches.map(({ index }) => `${file}:2:${index + 1}: ${found}: ${fix}`));
  }
});

test("workflow のトークン、代役、説明やリンクは通し、新しいフォルダも調べる", () => {
  const examples = new Map([
    [".github/workflows/check.yml", "GITHUB_TOKEN"], ["dev/modules/github/api.ts", '"gh"'], ["dev/tools/run.test.ts", '"gh"'],
    ["README.md", "gh api"], ["mise.lock", "api.github.com"], ["src/template/mise.lock", "api.github.com"],
    [".agents/settings.json", '"GH_TOKEN"'], [".claude/hooks/run.sh", "gh pr view"],
    ["mise.toml", "${CHECK_BASE}"], ["src/template/mise.toml", '"github:microsoft/apm" = "0.39"'],
    ["src/links.ts", '"https://github.com/hyt-sasaki/whyline"'], ["dev/tasks/dashboard/turn.ts", "// gh のエラー本文"],
    ["new/tools/check.sh", "git status"],
  ]);
  const files = targets([...examples.keys()]);
  assert.deepEqual(files, [".github/workflows/check.yml", "dev/modules/github/api.ts", "mise.toml", "src/template/mise.toml", "src/links.ts", "dev/tasks/dashboard/turn.ts", "new/tools/check.sh"]);
  for (const file of files) assert.deepEqual(inspect(file, examples.get(file)!), []);
});

test("追跡ファイルがない場合も、すべて除外される場合も合格にしない", () => {
  for (const files of [[""], ["README.md", "dev/example.test.ts", ""]]) {
    assert.throws(() => targets(files), /検査するファイルがありません/);
  }
});

test("起動、環境変数、フックの項目名には場所と使うべき関数の置き場を示す", () => {
  for (const [file, source, value] of [
    ["dev/scan.ts", 'execFileSync("cue", args)', "cue"],
    ["src/run.ts", "run('cue', args)", "cue"],
    ["src/run.ts", 'launch("cue", args)', "cue"],
    ["src/run.ts", 'const command = "git"', "git"],
    ["src/read.ts", 'spawnSync("git", args)', "git"],
    ["src/read.ts", "process.env.GOGC", "GOGC"],
    ["src/read.ts", "process.env.GOMAXPROCS", "GOMAXPROCS"],
    ["src/read.ts", "const { GIT_DIR } = process.env", "GIT_DIR"],
    ["src/read.ts", "return { hookSpecificOutput: output }", "hookSpecificOutput"],
    ["src/read.ts", "hook.tool_input", "tool_input"],
    ["src/read.ts", "return { additionalContext: summary }", "additionalContext"],
    ["apm/.apm/hooks/new.cjs", 'spawnSync("git", args)', "git"],
    ["dev/modules/github/new.ts", 'execFile("cue", args)', "cue"],
    [".github/workflows/new.ts", 'process.env.OPA_URL', "OPA_URL"],
    ["src/other/external/new.ts", 'launch("readlink", args)', "readlink"],
    ["src/run.ts", 'execFileSync("jq", args)', "jq"],
    ["dev/new.ts", 'import { execFileSync as launch } from "node:child_process"; launch("jq", args)', "jq"],
    ["dev/new.ts", 'const { spawn: launch } = require("child_process"); launch("jq", args)', "jq"],
    ["dev/new.ts", 'spawn("jq", args)', "jq"],
    ["dev/new.ts", 'execSync("jq --version")', "jq"],
  ]) {
    assert.deepEqual(targets([file]), [file]);
    const errors = inspect(file, "\n" + source);
    assert.equal(errors.length, 1, source);
    const [error] = errors;
    assert.ok(error.startsWith(`${file}:2:${source.indexOf(value) + 1}: ${value}: `), error);
    assert.ok(error.includes("external/ の関数を使う。なければ足す"), error);
    if (file.startsWith("dev/")) assert.ok(!error.includes("src/external/"), error);
    if (file.startsWith("src/")) assert.ok(!error.includes("dev/modules/external/"), error);
  }
});

test("通信は external/ でも止め、先に通信する場所を決めるように伝える", () => {
  for (const [source, value] of [
    ['fetch("https://example.org")', "fetch"],
    ['new WebSocket("wss://example.org")', "WebSocket"],
    ["new EventSource(url)", "EventSource"],
    ["new XMLHttpRequest()", "XMLHttpRequest"],
    ["const request = fetch;", "request = fetch"],
    ["const request = fetch(url);", "fetch"],
  ]) {
    for (const file of ["dev/modules/external/new.ts", "src/external/new.ts", "dev/new.ts"]) {
      assert.deepEqual(inspect(file, source), [`${file}:1:${source.indexOf(value) + 1}: ${value}: ${network}`]);
    }
  }
});

test("窓口の中の起動、Node.js 自身、説明、雛形、受け入れテストを通す", () => {
  for (const [file, source] of [
    ["dev/modules/external/cue.ts", 'execFileSync("cue", args)'],
    ["src/external/git.ts", 'spawnSync("git", args)'],
    ["src/external/new.ts", 'execFileSync("jq", args); spawnSync("readlink", args)'],
    ["dev/modules/external/new.ts", 'spawnSync("mise", args); process.env.GOGC; hook.tool_input'],
    ["scenarios/example.patch", '+import "execa";'],
    ["src/main.ts", 'import { spawnSync } from "node:child_process"; spawnSync(process.execPath, args)'],
    ["src/read.ts", '// execFileSync("cue", args)\n/* spawnSync("git", args) */'],
    ["new/read.mjs", '/* import "execa";\nfetch("https://example.org"); */'],
    ["dev/new.ts", 'const help = "「git」と「cue」の実行を確認してください。"'],
    ["dev/new.ts", 'const help = "git と cue の使い方"'],
    ["new/run.sh", "echo ok # GIT_DIR は不要"],
    ["src/template/mise.toml", 'cue = "0.18"'],
    ["acceptance/git.test.ts", 'import { spawnSync } from "node:child_process"; spawnSync("git", args)'],
    ["src/kernel/source-paths.ts", 'conditionNames: ["node", "require"]'],
    ["dev/check.ts", 'import { readFile } from "node:fs/promises"; require("./local.cjs")'],
  ]) assert.deepEqual(inspect(file, source), [], source);
});

test("例外を消すと使う場所で落ち、使わない例外は残せる", () => {
  for (const [name, file, source] of [
    ["CUE", ".github/workflows/required-checks.ts", 'execFileSync("cue", args)'],
    ["git", "fixtures/policy.test.ts", "process.env.GIT_NO_LAZY_FETCH"],
    ["フック", "apm/.apm/hooks/session-start.cjs", "hook.tool_input"],
    ["GitHub", "dev/modules/github/api.ts", 'execFileSync("gh", args)'],
  ]) {
    assert.deepEqual(inspect(file, source), []);
    assert.deepEqual(inspect(file, "export {};"), []);
    const list = partners.filter(p => p.name !== name);
    const errors = inspect(file, source, list);
    assert.equal(errors.length, 1, source);
    assert.ok(errors[0].startsWith(file + ":1:"), errors[0]);
  }
});

test("check:deps と Oxlint が、外部の読み込みと再公開、フォルダーの間の逆向きの import を、ファイルごとに 1 回だけ示す", async () => {
  const direct = "src/ なら src/external/、dev/ なら dev/modules/external/ の関数を使う。なければ足す";
  const declare = "先に package.json に加える PR を出す";
  const node = "この import を外し、src/external/ に用途に合った関数を作って使う（例：ファイルを読む、一覧を作る）。";
  const only = (place: string, allowed: string) => `${place} から使ってよいのは${allowed}。両方で使う処理は、どちらからも使える場所に移す。`;
  const reexport = "そのまま再公開するのをやめ";
  const shared = "相手のフォルダーの public.ts から import する。書かれていなければ、そのフォルダーが受け持つ知識かを確認してから public.ts に足す。";
  const own = "その知識を受け持つ dev/modules/ のフォルダーへ移す。";
  const explainer = "apm/.apm/skills/whyline-explainer/scripts/";
  const unlisted = ["new/place.mjs", "dev/new-tool.ts"];
  const bad = [
    ["src/kernel/read.ts", 'import { parse } from "unbash"', direct],
    ["src/kernel/type.ts", 'import type { SyntaxNode } from "unbash"', direct],
    ["src/kernel/require.ts", 'require("unbash")', direct],
    ["src/kernel/typeof.ts", 'type T = typeof import("unbash")', direct],
    ["src/kernel/node.ts", 'type T = import("unbash").SyntaxNode', direct],
    ["src/kernel/dynamic.ts", 'await import("unbash")', direct],
    ["src/kernel/template.ts", "await import(`unbash`)", direct],
    ["src/kernel/alias.ts", 'import { createRequire as make } from "node:module"; make(import.meta.url)("unbash")', direct],
    ["src/kernel/export.ts", 'export { parse } from "unbash"', reexport],
    ["src/read.ts", 'import { Store } from "oxigraph"', direct],
    ["src/tools/test-extra.ts", 'import { spawn } from "node:child_process"', direct],
    ["src/read.cjs", 'require("child_process")', direct],
    ["src/start.ts", 'await import("node:child_process")', direct],
    ["src/main.ts", 'import "unbash"', direct],
    ["dev/tasks/a/read.ts", 'import "module"', direct],
    [".github/workflows/new.ts", 'import "node:child_process"', direct],
    ["apm/config/check.mjs", 'import "unbash"', direct],
    ["fixtures/external/other.mjs", 'import "typescript"', direct],
    ["src/external/public.ts", 'export * from "unbash"', reexport],
    ["src/external/mixed.ts", 'import { parse } from "unbash"; export * from "unbash"; parse("ls")', reexport],
    ["dev/modules/external/named.ts", 'import { parse } from "unbash"; export { parse } from "unbash"; parse("ls")', reexport],
    ["dev/modules/external/types.ts", 'export type { SyntaxNode } from "unbash"', reexport],
    ["dev/modules/external/process.ts", 'export { exec } from "node:child_process"', reexport],
    ["src/external/missing.ts", 'import { run } from "execa"', declare],
    ["dev/modules/external/scoped.ts", 'export * from "@vendor/tool/api"', declare],
    ["dev/modules/external/load.ts", 'require("execa")', declare],
    ["dev/modules/external/async.ts", 'await import("execa")', declare],
    ["src/external/installed.ts", 'import "oxc-parser"', declare],
    ["dev/tasks/a/outside.ts", 'import "oxc-parser"', declare],
    ["src/external/https.ts", 'import "node:https"', network],
    ["dev/modules/external/http.ts", 'require("http")', network],
    ["dev/modules/external/net.ts", 'import("node:net")', network],
    ["src/kernel/dns.ts", 'import "node:dns/promises"', network],
    ["src/kernel/files.ts", 'import { readFileSync } from "node:fs"', node],
    ["src/kernel/promises.ts", 'import { readFile } from "fs/promises"', node],
    ["src/kernel/reporters.ts", 'import type { spec } from "node:test/reporters"', node],
    ["src/kernel/worker.ts", 'import { Worker } from "node:worker_threads"', node],
    ["src/tools/files.ts", 'export { readFileSync } from "node:fs"', reexport],
    ["src/external/files.ts", 'export { readFileSync } from "node:fs"', reexport],
    ["src/external/files-mixed.ts", 'import { readFileSync } from "node:fs"; export * from "node:fs"; readFileSync("a")', reexport],
    ["src/tools/worker.ts", 'export { Worker } from "node:worker_threads"', node],
    ["src/external/up.ts", 'import "../kernel/graph.ts"', only("src/external/", "同じ場所の中だけ")],
    ["src/kernel/up.ts", 'import "../tools/paths.ts"', only("src/kernel/", " src/external/")],
    ["src/tools/up.ts", 'import "../local.ts"', only("src/tools/", " src/kernel/、src/external/")],
    ["src/up.ts", 'import "../dev/modules/github/tool.ts"', only("src/", " src/")],
    ["apm/config/up.mjs", 'import "../../dev/modules/github/tool.ts"', only("apm/config/", "同じ場所の中だけ")],
    ["apm/.apm/hooks/up.cjs", 'require("../../../src/external/use.ts")', only("apm/", "同じ場所の中だけ")],
    // 配る解説スキルのコマンドは 1 つだけで動き、dev/ からは public.ts だけを使う。
    [explainer + "up.ts", 'import "../../../../../src/external/use.ts"', only(explainer, "同じ場所の中だけ")],
    ["dev/tasks/a/explainer.ts", `import "../../../${explainer}inner.ts"`, only("dev/tasks/", ` dev/modules/、src/kernel/、.github/workflows/、${explainer}public.ts`)],
    ["src/tools/explainer.ts", `import "../../${explainer}public.ts"`, only("src/tools/", " src/kernel/、src/external/")],
    [".github/workflows/up.ts", 'import "../../dev/modules/github/tool.ts"', only(".github/workflows/", "同じ場所の中だけ")],
    ["dev/modules/external/up.test.ts", 'import "../github/tool.ts"', only("dev/modules/external/", "同じ場所の中だけ")],
    ["dev/modules/github/product.ts", 'import type {} from "../../../src/external/use.ts"', only("dev/modules/", ` dev/modules/external/、src/kernel/、.github/workflows/、${explainer}public.ts`)],
    ["dev/tasks/a/kit.test.ts", 'import "../../kit-tests/use.ts"', only("dev/tasks/", ` dev/modules/、src/kernel/、.github/workflows/、${explainer}public.ts`)],
    ["dev/kit-tests/up.test.ts", 'import "../../fixtures/use.ts"', only("dev/kit-tests/", ` dev/modules/、dev/tasks/kit/、src/、${explainer}`)],
    ["fixtures/up.test.ts", 'import "../src/external/use.ts"', only("fixtures/", " src/kernel/")],
    ["acceptance/up.test.ts", 'import "../fixtures/use.ts"', only("acceptance/", " test-support/、dev/modules/、src/")],
    // dev/ の分け方（#684）。フォルダーの中身は、public.ts からだけ使う。
    ["dev/tasks/a/inner.test.ts", 'import "../../modules/roadmap/inner.ts"', shared],
    ["dev/modules/merge/inner.ts", 'import "../roadmap/inner.ts"', shared],
    ["dev/kit-tests/inner.test.ts", 'import "../modules/roadmap/inner.ts"', shared],
    ["acceptance/inner.test.ts", 'import "../dev/modules/roadmap/inner.ts"', shared],
    ["dev/modules/merge/task.test.ts", 'import "../../tasks/a/use.ts"', "使う処理を、" + own],
    ["dev/modules/external/task.ts", 'import "../../tasks/a/use.ts"', "使う処理を、" + own],
    ["dev/tasks/b/other.test.ts", 'import "../a/use.ts"', "ほかでも使う処理を、" + own],
    ["dev/kit-tests/task.test.ts", 'import "../tasks/a/use.ts"', "ほかでも使う処理を、" + own],
    ["acceptance/task.test.ts", 'import "../dev/tasks/a/use.ts"', "ほかでも使う処理を、" + own],
    [".github/workflows/task.ts", 'import "../../dev/tasks/a/use.ts"', "ほかでも使う処理を、" + own],
    ["task.config.ts", 'import "./dev/tasks/a/use.ts"', "ほかでも使う処理を、" + own],
    ["test-support/up.ts", 'import "../acceptance/route.ts"', only("test-support/", "同じ場所の中だけ")],
    ["dev/tasks/a/weekly.ts", 'import "../../../acceptance/route.ts"', only("dev/tasks/", ` dev/modules/、src/kernel/、.github/workflows/、${explainer}public.ts`)],
    ["dev/kit-tests/route.test.ts", 'import "../../acceptance/route.ts"', only("dev/kit-tests/", ` dev/modules/、dev/tasks/kit/、src/、${explainer}`)],
    ["dev/tasks/a/daily.ts", 'import "../../../test-support/run.ts"', "test-support/ は、dev/ のテストではないファイルから使わない。両方で使う処理は、どちらからも使える場所に移す。"],
    ["dev/tasks/a/suite.ts", 'import "./ignored.test.ts"', "使う処理を、テストではないファイルに移す"],
    ["fixtures/suite.ts", 'import "../dev/tasks/a/ignored.test.ts"', "使う処理を、テストではないファイルに移す"],
  ];
  using dir = mkdtempDisposableSync(join(tmpdir(), "whyline-external-"));
  const cwd = dir.path;
  const kit = join(import.meta.dirname, "../../..");
  const put = (file: string, source: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), source);
  };
  for (const [file, source] of bad) put(file, source);
  const indirect = ["src/external/again.ts", "dev/modules/external/nested/again.ts", "dev/modules/external/again.mts"];
  for (const file of indirect) put(file, 'import { parse } from "unbash"; export { parse };');
  put("src/external/type.ts", 'import type { SyntaxNode } from "unbash"; export type { SyntaxNode };');
  indirect.push("src/external/type.ts");
  put("src/external/use.ts", 'import { parse } from "unbash"; export function read(s: string) { return parse(s); }');
  put("dev/modules/external/use.ts", 'import "typescript"; import "node:module"; import "node:child_process";');
  put("src/local.ts", 'import { join } from "node:path"; export { join };');
  put("src/tools/paths.ts", 'import "node:path"; import "node:url";');
  put("src/external/node.ts", 'import "node:fs"; import "fs/promises"; import type {} from "node:test/reporters"; import "node:worker_threads";');
  put("src/external/load.ts", 'import "node:module"; const parser: typeof import("unbash") = require("unbash");');
  put("src/kernel/changes.ts", 'import "node:child_process"');
  put("src/kernel/graph.ts", 'import "oxigraph"');
  put("dev/modules/github/tool.ts", 'import "marked"; import "child_process";');
  put("apm/.apm/hooks/new.cjs", 'require("node:child_process")');
  for (const file of ["acceptance/route.ts", "test-support/run.ts", ".agents/hook.mjs", ".claude/hook.cjs", "dev/tasks/a/ignored.test.ts"]) {
    put(file, 'import "node:https"; import "unbash"; import "node:child_process"; export * from "node:fs";');
  }
  put("acceptance/use.test.ts", 'import "./route.ts"; import "../test-support/run.ts"; import "../dev/modules/external/use.ts"; import "../src/external/use.ts";');
  put(explainer + "inner.ts", 'import "node:child_process"; import "oxc-parser"; import "oxc-resolver"; import "playwright-core"; import "./public.ts";');
  put(explainer + "public.ts", "export {};");
  put(explainer + "package.json", JSON.stringify({ type: "module", dependencies: { "oxc-parser": "*", "oxc-resolver": "*", "playwright-core": "*" } }));
  put("dev/tasks/a/map.ts", `import "../../../${explainer}public.ts"`);
  put("dev/kit-tests/explainer.test.ts", `import "../../${explainer}inner.ts"`);
  put("dev/modules/roadmap/inner.ts", "export {};");
  put("dev/modules/roadmap/public.ts", 'export * from "./inner.ts"');
  put("dev/tasks/kit/use.ts", "export {};");
  put("dev/kit-tests/use.ts", 'import "../modules/github/tool.ts"; import "../modules/roadmap/public.ts"; import "../tasks/kit/use.ts"; import "../modules/external/use.ts"; import "../../src/external/use.ts";');
  put("dev/kit-tests/run.test.ts", 'import "../../test-support/run.ts"; import "../../root.ts";');
  put("dev/tasks/a/use.ts", 'import "./same.ts"; import "../../modules/external/use.ts"; import "../../modules/roadmap/public.ts"; import "../../../src/kernel/graph.ts"; import "../../../.github/workflows/use.ts";');
  put("dev/tasks/a/same.ts", "export {};");
  put("fixtures/use.ts", 'import "../src/kernel/graph.ts"');
  put(".github/workflows/use.ts", "export {};");
  put("root.ts", "export {};");
  for (const file of unlisted) put(file, "export {};");
  git(cwd, "init", "-q", "--template=");
  git(cwd, "add", "-f", ".");
  put("untracked.mjs", 'import "node:https"');
  put("package.json", JSON.stringify({
    type: "module", dependencies: { unbash: "*", oxigraph: "*" }, devDependencies: { marked: "*", typescript: "*" },
  }));
  for (const file of ["tsconfig.json", "apm/config/tsconfig.json"]) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    copyFileSync(join(kit, file), join(cwd, file));
  }
  symlinkSync(join(kit, "node_modules"), join(cwd, "node_modules"), "junction");

  // 違反側と通る側で、解析ツールの読み込みは 1 回にする。
  const original = process.cwd();
  try {
    process.chdir(cwd);
    const { check } = await import(pathToFileURL(join(kit, ".dependency-cruiser.ts")).href) as
      { check: () => Promise<{ output: string; exitCode: number }> };
    const { output, exitCode } = await check();
    assert.notEqual(exitCode, 0, output);
    const reports = output.split(/^  error /m).slice(1);
    for (const file of unlisted) {
      const place = reports.filter(line => line.includes(`: ${file}\n`));
      assert.equal(place.length, 1, output);
      assert.match(place[0], /使ってよい相手の一覧にない。dev\/ なら dev\/modules\/ か dev\/tasks\/ のフォルダーに置く/);
    }
    git(cwd, "rm", "-q", "--cached", ...unlisted);
    assert.equal(reports.length, bad.length + unlisted.length, output);
    for (const [file, , advice] of bad) {
      const report = reports.filter(line => line.includes(`: ${file} → `));
      assert.equal(report.length, 1, file + "\n" + output);
      // 長い直し方は、空白の所で折り返して表示される。
      assert.ok(report[0].replace(/\s+/g, " ").includes(advice), report[0]);
      put(file, "");
    }
    // #494 で移したあとも、使わなくなった許可が検査を止めない。
    put("src/kernel/changes.ts", 'import { read } from "../external/use.ts";');
    const fixed = await check();
    assert.equal(fixed.exitCode, 0, fixed.output);
    assert.match(fixed.output, /no dependency violations/);
  } finally {
    process.chdir(original);
  }
  // 再公開の判定に型は要らない。対象とフォルダー別の規則をそのまま一時リポジトリで使う。
  put(".oxlintrc.json", JSON.stringify({ ignorePatterns: oxlint.ignorePatterns, overrides: oxlint.overrides }));
  const lint = spawnSync(process.execPath, [
    "node_modules/oxlint/bin/oxlint", "--format=json", "--threads=1", ...indirect, "src/external/use.ts", "src/local.ts",
  ], { cwd, encoding: "utf8", timeout: 30_000 });
  assert.ifError(lint.error);
  assert.equal(lint.status, 1, lint.stderr + lint.stdout);
  const { diagnostics } = JSON.parse(lint.stdout) as { diagnostics: { filename: string; code: string; severity: string }[] };
  assert.deepEqual(diagnostics.map(d => `${d.filename} ${d.code} ${d.severity}`).sort(),
    indirect.map(file => `${file} unicorn(prefer-export-from) error`).sort());
});
