import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { devNull, homedir } from "node:os";
import { delimiter, join } from "node:path";
import { marked, type MarkedToken } from "marked";

// Let mise decide whether a placeholder is part of a task name or just an
// argument. A fresh token cannot be mistaken for literal text in the skill.
const PLACEHOLDER = `__whyline_${randomUUID()}__`;

// Split one command into literal arguments. Never expand variables, substitutions or globs.
function miseArgs(text: string, start: number, where: string) {
  const args: string[] = [];
  let word: string | undefined;
  let quote = "";
  let i = start;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === "<") {
      const placeholder = /^<[^<>\n]+>/.exec(text.slice(i));
      if (placeholder) {
        word = (word ?? "") + PLACEHOLDER;
        i += placeholder[0].length - 1;
        continue;
      }
    }
    if (!quote && (/[;&|<>\n]/.test(c) || (c === "#" && word === undefined))) break;
    if (c === "\\" && quote !== "'" && text[i + 1] === "\n") {
      i++;
      continue;
    }
    if (!quote && /[ \t]/.test(c)) {
      if (word !== undefined) args.push(word);
      word = undefined;
      continue;
    }
    word ??= "";
    if (c === quote) quote = "";
    else if (!quote && (c === "'" || c === '"')) quote = c;
    else if (c === "\\" && quote !== "'" && (!quote || /["\\$\x60]/.test(text[i + 1]))) {
      if (++i === text.length) throw new Error(`${where}: mise run の引数が途中で終わっています。`);
      word += text[i];
    } else word += c;
  }
  if (quote) throw new Error(`${where}: mise run の引用符が閉じていません。`);
  if (word !== undefined) args.push(word);
  return { args: args.map((arg) => arg.replace(/\0\d+/g, "")), end: i };
}

const miseOptions = {
  timeout: 30_000,
  env: {
    ...process.env,
    // "run --no-global" is picker-only and conflicts with a named task.
    // Keep user and system tasks out of this process's configuration search.
    MISE_CONFIG_DIR: devNull, MISE_GLOBAL_CONFIG_FILE: undefined,
    MISE_SYSTEM_CONFIG_DIR: devNull, MISE_SYSTEM_CONFIG_FILE: undefined,
    // An ancestor scan can also find ~/.config/mise/tasks as project files.
    MISE_CEILING_PATHS: [process.env.MISE_CEILING_PATHS, homedir()].filter(Boolean).join(delimiter),
    // Don't let --yes grant trust or make a task file executable.
    MISE_COLOR: "0", MISE_NO_HOOKS: "1", __MISE_REQUIRE_EXPLICIT_TRUST: "1",
  },
};

// A single listing can confirm plain tasks. Leave options, file permissions,
// argument validation, dependencies and all unknown names to mise run.
let plainTasks: Set<string> | undefined;
function knownPlainTask(args: string[], where: string): boolean {
  const [name] = args;
  if (!name || name.startsWith("-") || name.includes(PLACEHOLDER) || args.includes(":::")) return false;
  if (!plainTasks) {
    try {
      const list = execFileSync("mise", ["tasks", "ls", "--json", "--hidden", "--no-global"], {
        ...miseOptions, encoding: "utf8",
      });
      type Task = { name: string; file: string | null; usage: string; depends: unknown[]; depends_post: unknown[] };
      const tasks = JSON.parse(list) as Task[];
      plainTasks = new Set(tasks
        .filter((task) => !task.file && !task.usage && task.depends?.length === 0 && task.depends_post?.length === 0)
        .map((task) => task.name));
    } catch (error) {
      throw new Error(`${where}: mise のタスク一覧を取得できません: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return plainTasks.has(name);
}

async function missingTask(args: string[], where: string): Promise<string | undefined> {
  // Even a dry run can load another project's executable config. Check the
  // unquoted arguments before mise sees them, without trying to locate TASK.
  for (const arg of args) {
    if (arg === "--") break;
    const changesConfig = /^--(?:at|at-setup|cd|env|flake|hook)(?:=|$)/.test(arg);
    const overridesDryRun = /^--(?:no-dry-run(?:=|$)|dry-run=(?!true$))/.test(arg);
    const unsafeShort = /^-[a-zA-Z]*(?:[CE]|n=)/.test(arg);
    if (changesConfig || overridesDryRun || unsafeShort) {
      throw new Error(`${where}: mise run の検査では ${arg} を使えません。`);
    }
  }
  if (knownPlainTask(args, where)) return;
  const missing = await new Promise<string | undefined>((resolve, reject) => {
    // Dependency providers can evaluate skip_if even during a dry run.
    execFile("mise", ["run", "--dry-run", "--no-deps", "--skip-tools", ...args], miseOptions, (error, _, stderr) => {
      if (!error) return resolve(undefined);
      // Missing dependencies also exit 1. Only accept mise's diagnostic for a named task.
      const name = /^(?:mise ERROR | +0: |error: )no (?:global |non-global )?task (.+) found$/m.exec(stderr)?.[1];
      if (error.code === 1 && name && !name.startsWith("-") && args.includes(name)) return resolve(name);
      reject(new Error(`${where}: mise run を検査できません: ${stderr.trim() || error.message}`));
    }).stdin?.end();
  });
  if (!missing?.includes(PLACEHOLDER)) return missing;
  // mise stops at the first missing task. Still check any following tasks.
  const next = args.indexOf(":::", args.indexOf(missing) + 1);
  return next < 0 ? undefined : missingTask(args.slice(next + 1), where);
}

type Usage = Map<string, Set<string>>;

function parseUsage(stderr: string): Usage {
  const verbs: Usage = new Map();
  // Collect literal targets per verb, stopping before arguments such as <ID> or [--base <ref>].
  for (const [, verb, target] of stderr.matchAll(/\bwhyline ([\w-]+)(?: ([\w-]+))?/g)) {
    const targets = verbs.get(verb) ?? new Set<string>();
    if (target) targets.add(target);
    verbs.set(verb, targets);
  }
  return verbs;
}

function missingWhyline(text: string, verbs: Usage): string | undefined {
  // Read consecutive names without crossing a command separator or a newline.
  const word = /(?:^|[ \t]+)(["']?)([\p{L}\p{N}_][\p{L}\p{N}_:./+@-]*)\1/uy;
  const verb = word.exec(text)?.[2];
  if (!verb || !verbs.size) return;
  const targets = verbs.get(verb);
  if (!targets) return verb;
  if (!targets.size) return;
  const target = word.exec(text)?.[2];
  if (target && !targets.has(target)) return `${verb} ${target}`;
}

async function checkFile(file: string, usage: Promise<Usage>): Promise<void> {
  // marked has no source positions and folds newlines in code spans. Tag the
  // program names first so identical commands in prose cannot shift a report.
  const source = readFileSync(file, "utf8").replaceAll("\0", "\uFFFD").split(/\r\n?|\n/)
    .map((line, i) => line.replace(/(?<![\w.:-])(?:whyline|mise)(?=\s|$)/g, `$&\0${i + 1}`)).join("\n");
  const snippets: string[] = [];
  void marked.walkTokens(marked.lexer(source), (leaf) => {
    const token = leaf as MarkedToken;
    if (token.type === "code" || token.type === "codespan") snippets.push(token.text);
  });
  for (const text of snippets) {
    const command = /(?:whyline\0(\d+)|mise\0(\d+)[ \t]+run)[ \t]+/g;
    let match;
    while ((match = command.exec(text))) {
      const [, verbLine, taskLine] = match;
      const where = `${file}:${verbLine ?? taskLine}`;
      let name;
      if (verbLine) {
        name = missingWhyline(text.slice(command.lastIndex), await usage);
      } else {
        const { args, end } = miseArgs(text, command.lastIndex, where);
        command.lastIndex = end;
        if (!args.length) continue;
        name = await missingTask(args, where);
      }
      if (!name) continue;
      console.error(`${where}: ${verbLine ? "whyline" : "mise run"} ${name} は存在しません`);
      process.exitCode = 1;
    }
  }
}

try {
  const [dir, ...extra] = process.argv.slice(2);
  if (!dir || extra.length) throw new Error("使い方: node dev/tasks/agents/skill-commands.ts <スキルのフォルダ>");

  // Read the CLI usage while mise checks tasks. With no verb, whyline prints
  // usage on stderr and exits non-zero. An empty list is a check failure.
  const usage = new Promise<Usage>((resolve) => {
    execFile(process.execPath, [join(import.meta.dirname, "../../../src/main.ts")], (_error, _stdout, stderr) => {
      resolve(parseUsage(stderr));
    });
  });

  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && /\.(?:md|markdown)$/i.test(entry.name)) {
      await checkFile(join(entry.parentPath, entry.name), usage);
    }
  }
  if (!(await usage).size) throw new Error("whyline の使い方から動詞を取得できません。");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message.replaceAll(PLACEHOLDER, "<…>"));
  process.exitCode = 2;
}
