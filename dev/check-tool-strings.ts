import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";

const registry = "config/tool-strings.json";
const exceptions = "config/tool-string-exceptions.json";

type Rule = { allow: string[]; match: string; next?: string };

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", timeout: 15_000 }).trim();
}

function baseCommit(): string {
  if (process.env.GITHUB_EVENT_NAME === "pull_request") {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"));
    const sha = event.pull_request?.base?.sha;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("PR の基点の SHA がありません。");
    return sha;
  }
  const remote = git("for-each-ref", "--format=%(refname)", "refs/remotes/origin/main");
  return git("merge-base", "HEAD", remote || "refs/heads/main");
}

// 再帰的な readdirSync はディレクトリへのリンクをたどるため、降りる前に調べる。
function* files(path: string): Generator<string> {
  const entry = lstatSync(path);
  if (entry.isSymbolicLink()) {
    console.error(`${path}: シンボリックリンクは使えません。通常のファイルかディレクトリに置き換えてください。`);
    process.exitCode = 1;
  } else if (entry.isDirectory()) {
    for (const name of readdirSync(path)) yield* files(`${path}/${name}`);
  } else if (entry.isFile()) {
    yield path;
  }
}

function check(): void {
  const rules: Record<string, Rule> = JSON.parse(readFileSync(registry, "utf8"));
  const tools = Object.entries(rules).map(([name, rule]) => {
    if (!rule.allow?.length || !rule.match) throw new Error(`${registry}: ${name} の allow と match を指定してください。`);
    const where = rule.allow.join("・") + (rule.next ? `（${rule.next}）` : "");
    return { name, allow: rule.allow, pattern: new RegExp(rule.match, "g"), where };
  });
  if (!tools.length) throw new Error(`${registry}: 検査する道具がありません。`);

  const unused = new Map<string, string>(Object.entries(JSON.parse(readFileSync(exceptions, "utf8"))));
  const count = unused.size;
  const base = baseCommit();
  const before = git("ls-tree", base, "--", exceptions) ? JSON.parse(git("show", `${base}:${exceptions}`)) : undefined;
  for (const [file, line] of unused) {
    // 一覧の導入時だけは、基点にすでにあった行を例外にできる。
    const existed = before ? before[file] === line
      : git("show", `${base}:${file}`).split(/\r?\n/).some((text) => text.trim() === line);
    if (!existed) {
      console.error(`${exceptions}: ${file} の例外を追加・変更できません。基点の一覧から削除するだけにしてください。`);
      process.exitCode = 1;
    }
  }

  for (const dir of ["src", "acceptance"]) {
    for (const path of files(dir)) {
      const lines = readFileSync(path, "utf8").split(/\r?\n/);
      for (const { name, allow, pattern, where } of tools) {
        if (allow.some((p) => p.endsWith("/") ? path.startsWith(p) : path === p)) continue;
        for (const [i, line] of lines.entries()) {
          const matches = line.match(pattern);
          if (!matches) continue;
          // 同じファイルでも同じ行を2度は許さない。
          if (unused.get(path) === line.trim()) {
            unused.delete(path);
            continue;
          }
          console.error(`${path}:${i + 1}: ${matches.join("・")}: ${name} 固有の書き方は ${where}に移し、ほかからはそこを通して使ってください。`);
          process.exitCode = 1;
        }
      }
    }
  }
  for (const file of unused.keys()) {
    console.error(`${exceptions}: ${file} の例外が不要になりました。一覧から削除してください。`);
    process.exitCode = 1;
  }
  if (!process.exitCode) console.log(`道具固有の文字列: 例外 ${count} 件、違反 0 件`);
}

try {
  check();
} catch (error) {
  console.error("道具固有の文字列を検査できません: " + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 2;
}
