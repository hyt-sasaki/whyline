import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { test } from "node:test";
import { parseSync, Visitor } from "oxc-parser";
import { gitOutput } from "./git.ts";
import { names, partners, type Partner } from "./partners.ts";

function targets(paths: string[]): string[] {
  const files = paths.filter(file => file &&
    !file.startsWith(".agents/") && !file.startsWith(".claude/") &&
    !(file.startsWith("dev/") && file.endsWith(".test.ts")) &&
    !/\.(?:md|markdown)$/i.test(file) && !/(?:^|\/)mise\.lock$/.test(file));
  assert.ok(files.length, "外部の相手を検査するファイルがありません。git ls-files と除外条件を確認してください。");
  return files;
}

const workflow = "workflow の env で一般の名前に移して渡す（例：CHECK_BASE）";
const dev = "dev/github/ の関数を使う。なければ足す";
const product = "製品は GitHub を直接知らない。読み出し先は差し替えられる形にする（DEC-m3kv）";
const unknown = "一覧にない相手です。まず既存の窓口で足りないかを見る。足りなければ src/external/ か dev/external/ に 1 ファイル作り、dev/external/partners.ts の一覧に 1 行足す";

function fix(file: string, partner?: Partner) {
  if (!partner) return unknown;
  if (partner.name === "GitHub") return file === "mise.toml" ? workflow : file.startsWith("dev/") ? dev : product;
  const side = file.match(/^(src|dev)\//)?.[0];
  if (partner.name === "Node.js") {
    const dir = side ? side + "external/" : "src/external/ か dev/external/";
    return "child_process の import を外し、起動する相手に応じて " + dir + " の窓口を使う。自分の Node.js の起動は dev/external/partners.ts の Node.js の行を確認する";
  }
  const gateway = side && partner.places.find(path => path.startsWith(side + "external/"));
  if (gateway) return partner.name + " をここで直接扱うのをやめ、" + gateway + " の窓口を使う";
  const places = partner.places.filter(path => !path.startsWith(".github/") && !/\.(?:test\.ts|patch)$/.test(path));
  const choices = places.length ? places : partner.places;
  return partner.name + " をここで直接扱うのをやめ、" + choices.join(" または ") + " の窓口を使う";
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

// import の形式に依らずパッケージ名を、起動では先頭のコマンド名を調べる。
// 変数や連結で作った名前はレビューで見る。src/ では起動の import 自体も絞る。
const packages = /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)(["'`])([^"'`\s]+)\1/g;
const commands = /(?:\b(promisify\s*\(\s*execFile\s*\)|[\w$]+)\s*\(|(?<![=!<>])=)\s*(["'`])([./]*[\w+-][\w+./-]*)(?=\2|\s)/g;
const launcher = /^(?:(?:exec(?:File)?|spawn)(?:Sync)?|run|promisify\s*\(\s*execFile\s*\))$/;
const aliases = /\b(?:exec(?:File)?|spawn)(?:Sync)?\s*(?:\bas\s+|:\s*)([\w$]+)/g;
const network = /^(?:http2?|https|tls|net|dgram|dns|quic)(?:\/|$)/;
const requests = /\b(?:fetch|WebSocket|EventSource|XMLHttpRequest)\s*\(/g;

function covers(place: string, file: string) {
  return place.endsWith("/") ? file.startsWith(place) : file === place;
}

function inspect(file: string, source: string, list = partners) {
  const text = code(file, source);
  const errors: string[] = [];
  const used = new Set<Partner>();
  const found = (index: number, value: string, partner?: Partner) => {
    if (partner) {
      used.add(partner);
      if ([...partner.places, ...partner.leaving ?? []].some(path => covers(path, file))) return;
    }
    const lines = source.slice(0, index).split(/\r\n?|\n/);
    errors.push(`${file}:${lines.length}:${lines.at(-1)!.length + 1}: ${value}: ${fix(file, partner)}`);
  };
  const acceptance = file.startsWith("acceptance/");
  for (const [name, pattern] of Object.entries(names)) {
    if (acceptance && name !== "GitHub") continue;
    // GitHub 専用の名前は従来どおり元の文面を調べる。
    const input = name === "GitHub" ? source : text;
    for (const match of input.matchAll(pattern)) found(match.index, match[0], list.find(p => p.name === name));
  }
  if (acceptance) return { errors, used };
  for (const match of text.matchAll(packages)) {
    const id = match[2];
    // CUE の import は npm パッケージを参照しない。
    if (file.endsWith(".cue") || /^(?:\.{1,2}\/|\/|#|@(?:octokit|actions)\/)/.test(id)) continue;
    const name = id.replace(/^node:/, "");
    if (isBuiltin(id) && name !== "child_process" && !network.test(name)) continue;
    const partner = list.find(p => p.imports?.some(pkg => name === pkg || name.startsWith(pkg + "/")));
    found(match.index + match[0].lastIndexOf(id), id, partner);
  }
  const launchers = new Set([...text.matchAll(aliases)].map(match => match[1]));
  for (const match of text.matchAll(commands)) {
    const [, call = "", quote, command] = match;
    if (call === "require" || call === "import" || command === "gh") continue;
    const partner = list.find(p => p.commands?.includes(command));
    // 起動だと断定できないときは一覧にある名前を文字列全体と照合し、説明文と区別する。
    if (!launcher.test(call) && !launchers.has(call) && (!partner || text[match.index + match[0].length] !== quote)) continue;
    found(match.index + match[0].lastIndexOf(command), command, partner);
  }
  for (const match of text.matchAll(requests)) {
    const arg = text.slice(match.index + match[0].length).trimStart();
    if (/^["'`]https:\/\/api\.github\.com\//.test(arg)) continue;
    found(match.index, match[0].split(/[\s(]/)[0]);
  }
  return { errors, used };
}

function violations(files: string[], read: (file: string) => string, list = partners) {
  const errors: string[] = [];
  const uses = new Map<string, Set<Partner>>();
  for (const file of files) {
    const result = inspect(file, read(file), list);
    errors.push(...result.errors);
    uses.set(file, result.used);
  }
  for (const partner of list) {
    for (const place of partner.places) {
      const targets = files.filter(file => covers(place, file));
      if (targets.length && !targets.some(file => uses.get(file)!.has(partner))) {
        const order = /^(?:src|apm)\//.test(place)
          ? "。実装と一覧は同じ PR で変えられないので、先に一覧だけの PR でこの場所を places から leaving に移し、実装の PR のあとで消す" : "";
        errors.push(`${place}: ${partner.name} を使っていません。dev/external/partners.ts の ${partner.name} の行からこの場所を除く${order}`);
      }
    }
  }
  return errors;
}

test("外部の相手を一覧にある場所だけで扱い、使わなくなった許可を残さない", () => {
  const tracked = gitOutput(["ls-files", "-z"], { timeout: 15_000 });
  const files = targets(tracked.split("\0"));
  const errors = violations(files, file => readFileSync(file, "utf8"));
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
    ["apm/.apm/hooks/session-start.cjs", 'execSync("gh pr view")', "gh pr", product],
    ["src/template/mise.toml", 'run = "gh issue list"', "gh issue", product],
    ["acceptance/run.test.ts", '"gh"', '"gh"', product],
    ["dev/new.ts", "process.env.GH_TOKEN", "GH_TOKEN", dev],
    ["dev/new.ts", "// GH_TOKEN", "GH_TOKEN", dev],
    ["dev/new.ts", 'import core from "@actions/core"', "@actions/core", dev],
  ]) {
    assert.deepEqual(targets([file]), [file]);
    assert.equal(inspect(file, "\n" + source).errors[0], `${file}:2:${source.indexOf(found) + 1}: ${found}: ${fix}`);
  }
});

test("workflow のトークン、代役、説明やリンクは通し、新しいフォルダも調べる", () => {
  const examples = new Map([
    [".github/workflows/check.yml", "GITHUB_TOKEN"], ["dev/github/api.ts", '"gh"'], ["dev/tools/run.test.ts", '"gh"'],
    ["README.md", "gh api"], ["mise.lock", "api.github.com"], ["src/template/mise.lock", "api.github.com"],
    [".agents/settings.json", '"GH_TOKEN"'], [".claude/hooks/run.sh", "gh pr view"],
    ["mise.toml", "${CHECK_BASE}"], ["src/template/mise.toml", '"github:microsoft/apm" = "0.39"'],
    ["src/links.ts", '"https://github.com/hyt-sasaki/whyline"'], ["dev/dashboard/turn.ts", "// gh のエラー本文"],
    ["new/tools/check.sh", "git status"],
  ]);
  const files = targets([...examples.keys()]);
  assert.deepEqual(files, [".github/workflows/check.yml", "dev/github/api.ts", "mise.toml", "src/template/mise.toml", "src/links.ts", "dev/dashboard/turn.ts", "new/tools/check.sh"]);
  for (const file of files) assert.deepEqual(inspect(file, examples.get(file)!).errors, []);
});

test("追跡ファイルがない場合も、すべて除外される場合も合格にしない", () => {
  for (const files of [[""], ["README.md", "dev/example.test.ts", ""]]) {
    assert.throws(() => targets(files), /検査するファイルがありません/);
  }
});

test("一覧の外での起動、環境変数、フックの形式、import には場所と窓口を示す", () => {
  for (const [file, source, value, place] of [
    ["dev/scan.ts", 'execFileSync("cue", args)', "cue", "dev/external/cue.ts"],
    ["src/run.ts", "run('cue', args)", "cue", "src/external/cue.ts"],
    ["src/run.ts", 'launch("cue", args)', "cue", "src/external/cue.ts"],
    ["src/run.ts", 'const command = "git"', "git", "src/external/git.ts"],
    ["src/read.ts", 'spawnSync("git", args)', "git", "src/external/git.ts"],
    ["src/read.ts", "process.env.GOGC", "GOGC", "src/external/cue.ts"],
    ["src/read.ts", "process.env.GOMAXPROCS", "GOMAXPROCS", "src/external/cue.ts"],
    ["src/read.ts", "const { GIT_DIR } = process.env", "GIT_DIR", "src/external/git.ts"],
    ["src/read.ts", "return { hookSpecificOutput: output }", "hookSpecificOutput", "src/external/agent-hook.ts"],
    ["src/read.ts", "hook.tool_input", "tool_input", "src/external/agent-hook.ts"],
    ["src/read.ts", "return { additionalContext: summary }", "additionalContext", "src/external/agent-hook.ts"],
    ["src/read.ts", 'import { Store } from "oxigraph"', "oxigraph", "src/kernel/graph.ts"],
    ["apm/.apm/hooks/new.cjs", 'spawnSync("git", args)', "git", "dev/external/git.ts"],
    ["new/tools/check.mjs", 'import "unbash"', "unbash", "src/external/shell.ts"],
    ["dev/github/new.ts", 'execFile("cue", args)', "cue", "dev/external/cue.ts"],
    [".github/workflows/new.ts", 'process.env.OPA_URL', "OPA_URL", "src/external/opa.ts"],
    ["src/tools/test-extra.ts", 'import { spawn } from "node:child_process"', "node:child_process", "src/external/"],
    ["src/read.cjs", 'const run = require("child_process")', "child_process", "src/external/"],
    ["src/read.ts", 'await import("node:child_process")', "node:child_process", "src/external/"],
  ]) {
    assert.deepEqual(targets([file]), [file]);
    const [error] = inspect(file, "\n" + source).errors;
    assert.ok(error?.startsWith(`${file}:2:${source.indexOf(value) + 1}: ${value}: `), error ?? source);
    assert.ok(error.includes(place) && error.includes("窓口を使う"), error);
    if (file.startsWith("dev/") && value === "cue") assert.ok(!error.includes("src/external/"), error);
    if (file.startsWith("src/") && value === "git") assert.ok(!error.includes("dev/external/"), error);
  }
});

test("一覧にないパッケージ、コマンド、通信には先に既存の窓口を案内する", () => {
  for (const [source, value] of [
    ['import { run } from "execa"', "execa"],
    ['export * from "@vendor/tool/api"', "@vendor/tool/api"],
    ['require("execa")', "execa"],
    ['await import("execa")', "execa"],
    ['execFileSync("jq", args)', "jq"],
    ['import { execFileSync as launch } from "node:child_process"; launch("jq", args)', "jq"],
    ['const { spawn: launch } = require("child_process"); launch("jq", args)', "jq"],
    ['spawn("jq", args)', "jq"],
    ['execSync("jq --version")', "jq"],
    ['fetch("https://example.org")', "fetch"],
    ['import "node:https"', "node:https"],
    ['require("http")', "http"],
    ['import("node:net")', "node:net"],
  ]) {
    const file = "dev/external/new.ts";
    assert.deepEqual(inspect(file, source).errors, [`${file}:1:${source.indexOf(value) + 1}: ${value}: ${unknown}`]);
  }
});

test("窓口の中の起動、Node.js 自身、説明、雛形、受け入れテストを通す", () => {
  for (const [file, source] of [
    ["dev/external/cue.ts", 'execFileSync("cue", args)'],
    ["src/external/git.ts", 'spawnSync("git", args)'],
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
  ]) assert.deepEqual(inspect(file, source).errors, [], source);
});

test("許可を 1 行消しても、使う場所で一覧にない相手として落ちる", () => {
  for (const [name, file, source] of [
    ["CUE", "dev/external/cue.ts", 'execFileSync("cue", args)'],
    ["git", "src/external/git.ts", "process.env.GIT_NO_LAZY_FETCH"],
    ["フック", "src/external/agent-hook.ts", "hook.tool_input"],
    ["GitHub", "dev/github/api.ts", 'execFileSync("gh", args)'],
    ["Oxigraph", "src/tools/query.ts", 'import("oxigraph")'],
    ["Node.js", "src/main.ts", 'require("node:child_process")'],
  ]) {
    assert.deepEqual(inspect(file, source).errors, []);
    const list = partners.filter(p => p.name !== name);
    const [error] = inspect(file, source, list).errors;
    assert.ok(error?.startsWith(file + ":1:") && error.endsWith(unknown), error ?? source);
  }
});

test("既存ファイルの未使用の許可を相手ごとに示し、まだないファイルには求めない", () => {
  const file = "dev/external/git.ts";
  const stale = violations([file], () => 'spawnSync("git", args); // execFileSync("tar", args)',
    partners.filter(p => p.name === "git" || p.name === "tar"));
  assert.equal(stale.length, 1);
  assert.match(stale[0], /^dev\/external\/git\.ts: tar を使っていません。.*partners\.ts.*除く$/);
  // 実装の PR では一覧を直せないので、先に一覧だけを変える順番も示す。
  const list = [{ name: "marked", imports: ["marked"], places: ["src/new.ts"], leaving: ["src/old.ts"] }];
  const moved = (user: string, partner = list) => violations(["src/old.ts", "src/new.ts", "src/other.ts"],
    path => path === user || path === "src/new.ts" ? 'import "marked"' : "", partner);
  assert.match(moved("src/new.ts", [{ ...list[0], places: ["src/old.ts", "src/new.ts"] }]).join(),
    /^src\/old\.ts: .*先に一覧だけの PR で.*leaving に移し、実装の PR のあとで消す$/);
  assert.deepEqual(moved("src/old.ts"), []);
  assert.deepEqual(moved("src/new.ts"), []);
  assert.match(moved("src/other.ts").join(), /^src\/other\.ts:1:/);
  assert.deepEqual(violations(["src/new.ts"], () => "", [{ name: "未導入", places: ["src/external/missing.ts"] }]), []);
  const marked = partners.filter(p => p.name === "marked");
  assert.equal(violations(["dev/a.ts"], () => "", marked).length, 1);
  assert.deepEqual(violations(["dev/a.ts", "dev/b.ts"], path => path === "dev/a.ts" ? "" : 'import "marked"', marked), []);
});
