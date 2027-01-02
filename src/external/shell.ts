import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import type { CommandArgument, SyntaxNode } from "unbash";
import { physicalPath } from "./symlinks.ts";

// Checks without commands (including output:diff's isolated kit) do not need the parser.
const require = createRequire(import.meta.url);
const parser = () => require("unbash") as typeof import("unbash");

type Scope = { cwd: string; via: { argv: string[] }[]; args_from_stdin: boolean };
type Command = Scope & {
  argv: string[];
  dynamic: number[];
  outside: string[];
  git?: { subcommand: string; args: string[] };
};

// The part a word starts with, looking inside double quotes. Single quotes stay one literal part.
function leadingPart(word: CommandArgument) {
  if (word.type === "Assignment") return;
  const first = word.parts?.[0];
  return first?.type === "DoubleQuoted" ? first.parts[0] : first;
}

function argument(word: CommandArgument) {
  if (word.type === "Assignment") return word.text;
  // Only the source spelling distinguishes ~/file from '~/file' after quote removal.
  if (word.text === "~" || word.text.startsWith("~/")) return homedir() + word.value.slice(1);
  const root = leadingPart(word)?.text;
  if (root === "$HOME" || root === "${HOME}") return homedir() + word.value.slice(root.length);
  return word.value;
}

function dynamic(arg: CommandArgument): boolean {
  if (arg.type === "Assignment") return arg.value.type === "ArrayValue" || dynamic(arg.value);
  return arg.parts?.some((part) => {
    if (part.type === "DoubleQuoted") return part.parts.some((child) => child.type !== "Literal");
    return part.type !== "Literal" && part.type !== "SingleQuoted" && part.type !== "AnsiCQuoted";
  }) ?? false;
}

// Only separate option values consume another word. Attached values stay in the option.
// Short options can share one dash: exec -la name is exec -l -a name.
function readOption(argv: string[], at: number, withValue: string[]): { name: string; end: number; value?: string } {
  const word = argv[at];
  const short = /^-[^-]/.test(word) ? [...word].findIndex((letter, i) => i > 0 && withValue.includes("-" + letter)) : -1;
  // mise also takes -C=dir. env and sudo look for a directory named =dir and fail, so the = never matters there.
  const [name, attached] = short > 0
    ? ["-" + word[short], word.slice(short + 1).replace(/^=/, "") || undefined]
    : splitLong(word);
  if (!withValue.includes(name)) return { name, end: at + 1 };
  return { name, end: attached === undefined ? at + 2 : at + 1, value: attached ?? argv[at + 1] };
}

function splitLong(word: string): [name: string, attached?: string] {
  const equals = word.startsWith("--") ? word.indexOf("=") : -1;
  return equals < 0 ? [word] : [word.slice(0, equals), word.slice(equals + 1)];
}

function readOptions(argv: string[], withValue: string[], chdir: string[] = []) {
  let end = 1;
  let dir: string | undefined;
  while (argv[end]?.startsWith("-")) {
    if (argv[end] === "--") return { end: end + 1, dir };
    const option = readOption(argv, end, [...withValue, ...chdir]);
    end = option.end;
    if (chdir.includes(option.name)) dir = option.value ?? dir;
  }
  return { end, dir };
}

const miseChdir = ["-C", "--cd"];
const miseValues = ["-E", "--env", "-j", "--jobs"];

// mise exec takes tool@version words and options in any order, then either -- and a command or -c and a script.
function miseExec(argv: string[]): { command?: number; script?: Script; dir?: string } {
  let { end, dir } = readOptions(argv, miseValues, miseChdir);
  if (argv[end] !== "exec" && argv[end] !== "x") return {};
  let script: Script | undefined;
  for (end++; end < argv.length;) {
    if (argv[end] === "--") return { command: end + 1, dir };
    const { name, end: next, value } = readOption(argv, end, [...miseValues, ...miseChdir, "-c", "--command"]);
    // Options after the script, such as -C, still apply.
    if ((name === "-c" || name === "--command") && value !== undefined) script = { start: next - 1, end: next, text: value };
    if (miseChdir.includes(name)) dir = value ?? dir;
    end = next;
  }
  return { script: script && { ...script, dir }, dir };
}

function prefix(name: string, argv: string[]): { end: number; dir?: string } {
  switch (name) {
    case "env":
    case "sudo": {
      const options = name === "env"
        ? readOptions(argv, ["-P", "-u", "--unset", "-a", "--argv0"], ["-C", "--chdir"])
        : readOptions(argv, ["-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-C", "--close-from"], ["-D", "--chdir"]);
      while (/^[a-zA-Z_]\w*=/.test(argv[options.end])) options.end++;
      return options;
    }
    case "timeout": return { end: readOptions(argv, ["-s", "--signal", "-k", "--kill-after"]).end + 1 };
    case "xargs": return readOptions(argv, ["-a", "--arg-file", "-d", "--delimiter", "-E", "-I", "-J", "-R", "-S", "--process-slot-var", "-L", "-n", "--max-args", "-P", "--max-procs", "-s", "--max-chars"]);
    case "mise": {
      const { command = 0, dir } = miseExec(argv);
      return { end: command, dir };
    }
    case "nohup": return readOptions(argv, []);
    case "nice": return readOptions(argv, ["-n", "--adjustment"]);
    case "exec": return readOptions(argv, ["-a"]);
    case "command": {
      const { end } = readOptions(argv, []);
      // -v and -V only look the command up.
      return { end: argv.slice(1, end).some((flag) => /^-[a-zA-Z]*[vV]/.test(flag)) ? 0 : end };
    }
    case "rtk": return { end: 1 };
    default: return { end: 0 };
  }
}

function unwrap(argv: string[], onPrefix: (name: string, args: string[], dir?: string) => void) {
  for (;;) {
    const name = basename(argv[0]);
    const { end, dir } = prefix(name, argv);
    if (!end || end >= argv.length) return argv;
    onPrefix(name, argv.slice(0, end), dir);
    argv = argv.slice(end);
  }
}

// The text that a shell will run, the words that hold it, and where it runs.
type Script = { start: number; end: number; text: string; dir?: string };

function script(argv: string[]): Script | undefined {
  switch (basename(argv[0])) {
    case "bash":
    case "sh": {
      // Options can follow -c, and the script is the first word after them all.
      // A -c after a script name is an argument to the script.
      let isText = false;
      let i = 1;
      for (; /^[-+]/.test(argv[i] ?? ""); i++) {
        if (argv[i] === "--" || argv[i] === "-") {
          i++;
          break;
        }
        if (/^-[a-zA-Z]*c/.test(argv[i])) isText = true;
        if (/^[-+][a-zA-Z]*[oO]|^--(?:rcfile|init-file)$/.test(argv[i])) i++;
      }
      return isText ? textAt(argv, i, i + 1) : undefined;
    }
    case "eval": return textAt(argv, readOptions(argv, []).end, argv.length);
    case "mise": return miseExec(argv).script;
  }
}

function textAt(argv: string[], start: number, end: number): Script | undefined {
  return start < argv.length ? { start, end, text: argv.slice(start, end).join(" ") } : undefined;
}

// In bash -c "echo $(date)" the outer shell already ran the substitution.
function substitutions(args: CommandArgument[]) {
  return args.flatMap((arg) => arg.type === "Word" ? arg.parts ?? [] : [])
    .flatMap((part) => part.type === "DoubleQuoted" ? [...part.parts] : [part])
    .filter((part) => part.type === "CommandExpansion").map((part) => part.text);
}

function pathWord(word: CommandArgument) {
  if (word.type === "Assignment") return word.text;
  const root = leadingPart(word);
  const expansion = root?.type === "SimpleExpansion" || root?.type === "ParameterExpansion"
    || root?.type === "CommandExpansion";
  return expansion && word.value.startsWith(root.text + "/") ? word.value.slice(root.text.length + 1) : word.value;
}

// The program is a file whenever it is written as a path, even if it is named like an interpreter.
function taskFiles([program, ...args]: string[], stdin: string[]): string[] {
  const name = posix.basename(program);
  const paths = program.includes("/") ? [program] : [];
  if (name === "npx" && args[0] === "tsx") return [...paths, ...taskFiles(args, stdin)];
  if (!/^(?:node|tsx|bun|bash|sh|python[23]?|ruby)$/.test(name)) return paths;
  let option = false;
  for (const arg of args) {
    if (/^(-[cep]|--(?:eval|print))(?:=|$)/.test(arg)) return paths;
    if (arg.startsWith("-")) {
      const [flag, value] = splitLong(arg);
      if (value !== undefined) paths.push(value);
      option = value === undefined && flag !== "--";
      continue;
    }
    paths.push(arg);
    // The word after an option can be its value or the script, so look at the next word too.
    if (!option && !args.includes("--test")) return paths;
    option = false;
  }
  return [...paths, ...stdin];
}

/** 文の中の、ファイルの名前になりうる語をすべて返す。シェルの文として読めないときに、呼ばれるファイルを見落とさないために使う。 */
export function possiblePaths(text: string) {
  // $ROOT/tools/a.ts names tools/a.ts when the folder is the repository. Any other folder is not a tracked file.
  return text.replace(/\$(?:\w+|\{\w+\})\//g, "").split(/[\s"'`()<>|&;{}[\],=$]+/).filter(Boolean).map((word) => posix.normalize(word));
}

// Hook arguments are already separate words. Never interpret their contents as shell syntax.
export function hookArguments(words: unknown[]) {
  return words.filter((word): word is string => typeof word === "string")
    .map(word => posix.normalize(word.replace(/^\$(?:\w+|\{[^}]+\}|\(.*?\))\//s, "")));
}

// Read committed names without consulting the working tree or dropping the program's directory.
export function shellPaths(text: string, source: "task" | "hook") {
  const { parse, forEachChild } = parser();
  const paths: string[] = [];
  function read(text: string, expanded?: string[]) {
    const tree = parse(text);
    // The parser stops at the first error. Another language, such as a Python task, is not a shell script at all.
    if (tree.errors?.length || /^\s*#!(?!.*\b(?:ba|da|k|z)?sh\b)/.test(text)) paths.push(...possiblePaths(text));
    visit(tree, expanded);
  }
  function visit(node: SyntaxNode, expanded?: string[]) {
    if (node.type === "CommandExpansion" && expanded?.includes(node.text)) return;
    if (source === "hook" && node.type === "Word") paths.push(pathWord(node));
    // Any command can hand its input to a shell, so read the input as a script.
    if (node.type === "HereDoc" && node.body) read(node.body.text);
    if (node.type === "HereString" && node.target) read(node.target.value);
    forEachChild(node, child => visit(child, expanded));
    if (node.type !== "Command" || !node.name) return;
    const words = [node.name, ...node.args];
    const argv = unwrap(words.map(pathWord), (_, [program]) => {
      if (source === "task" && program.includes("/")) paths.push(program);
    });
    const body = words.slice(words.length - argv.length);
    const inner = script(argv);
    if (inner) {
      if (source === "task" && argv[0].includes("/")) paths.push(argv[0]);
      read(inner.text, substitutions(body.slice(inner.start, inner.end)));
    } else if (source === "task") {
      const stdin = node.redirects.flatMap((r) => r.type === "Redirect" && r.operator === "<" && r.target ? [pathWord(r.target)] : []);
      paths.push(...taskFiles(argv, stdin));
    }
  }
  read(text);
  return paths.map(path => posix.normalize(path));
}

export function shellInput(text: string, cwd: string) {
  const { parse, forEachChild } = parser();
  const commands: Command[] = [];
  const problems: string[] = [];
  const linkTargets = new Map<string, string | undefined>();

  function directory(cwd: string, dir: string) {
    try {
      return physicalPath(cwd, dir, linkTargets);
    } catch (error) {
      // A loop or an unreadable path must not discard the other arguments or commands.
      problems.push(error instanceof Error ? error.message : String(error));
      return resolve(cwd, dir);
    }
  }

  function outside(cwd: string, arg: string) {
    // Without a trailing slash, rm removes a final link itself.
    const target = arg.endsWith(sep) ? directory(cwd, arg) : join(directory(cwd, dirname(arg)), basename(arg));
    const path = relative(process.cwd(), target);
    return path === ".." || path.startsWith(".." + sep) || isAbsolute(path);
  }

  function visit(node: SyntaxNode, scope: Scope, expanded?: string[]) {
    if (node.type === "CommandExpansion" && expanded?.includes(node.text)) return;
    if (node.type === "Script") {
      for (const error of node.errors ?? []) problems.push(error.message);
    }
    // Substitutions run before their enclosing command. Their cd, like a subshell's, stays local.
    const separate = node.type === "Subshell" || node.type === "Pipeline" || node.type === "Function"
      || node.type === "Coproc" || (node.type === "Statement" && node.background);
    forEachChild(node, (child) => visit(child, separate || child.type === "Script" ? { ...scope } : scope, expanded));
    if (node.type !== "Command" || !node.name) return;

    const words = [node.name, ...node.args];
    const via = [...scope.via];
    let { cwd, args_from_stdin } = scope;
    const argv = unwrap(words.map(argument), (name, args, dir) => {
      if (dir) cwd = directory(cwd, dir); // chdir follows links, unlike the shell's logical cd.
      if (name === "xargs") args_from_stdin = true;
      via.push({ argv: args });
    });

    const body = words.slice(words.length - argv.length);
    const positions = body.flatMap((word, i) => dynamic(word) ? [i] : []);
    const name = basename(argv[0]);
    argv[0] = name;
    const inner = script(argv);
    if (inner) {
      const { start, end, text, dir } = inner;
      if (dir) cwd = directory(cwd, dir);
      via.push({ argv: argv.slice(0, start) });
      visit(parse(text), { cwd, via, args_from_stdin }, substitutions(body.slice(start, end)));
      return;
    }
    const end = argv.indexOf("--");
    const command: Command = {
      argv, cwd, via, args_from_stdin, dynamic: positions,
      outside: argv.filter((arg, i) => i > 0 && (!arg.startsWith("-") || (end > 0 && i > end)) && outside(cwd, arg)),
    };
    if (name === "git") {
      const { end: i } = readOptions(argv, ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
      command.git = { subcommand: argv[i] ?? "", args: argv.slice(i + 1) };
    }
    commands.push(command);
    if (name === "cd" && via.length === scope.via.length) {
      const { end: i } = readOptions(argv, []);
      if (argv.length === 1) scope.cwd = homedir();
      else if (argv[i] && !positions.includes(i)) scope.cwd = resolve(scope.cwd, argv[i]);
    }
  }

  try {
    visit(parse(text), { cwd, via: [], args_from_stdin: false });
  } catch (error) {
    commands.length = 0;
    problems.push(error instanceof Error ? error.message : String(error));
  }
  return { version: 1, tool: "shell", text, commands, problems };
}
