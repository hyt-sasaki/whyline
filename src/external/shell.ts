import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import type { CommandArgument, SyntaxNode } from "unbash";
import { physicalPath } from "./symlinks.ts";

// Checks without commands (including output:diff's isolated kit) do not need the parser.
const require = createRequire(import.meta.url);
const parser = (): typeof import("unbash") => require("unbash");

type Scope = { cwd: string; via: { argv: string[] }[]; args_from_stdin: boolean };
type Command = Scope & {
  argv: string[];
  dynamic: number[];
  outside: string[];
  git?: { subcommand: string; args: string[] };
};

function argument(word: CommandArgument) {
  if (word.type === "Assignment") return word.text;
  // Only the source spelling distinguishes ~/file from '~/file' after quote removal.
  if (word.text === "~" || word.text.startsWith("~/")) return homedir() + word.value.slice(1);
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
function readOptions(argv: string[], withValue: string[], chdir?: string) {
  let end = 1;
  let dir: string | undefined;
  while (argv[end]?.startsWith("-")) {
    const flag = argv[end++];
    if (flag === "--") break;
    if (chdir && flag.startsWith(chdir)) dir = flag.slice(chdir.length) || argv[end++];
    else if (chdir && flag === "--chdir") dir = argv[end++];
    else if (chdir && flag.startsWith("--chdir=")) dir = flag.slice("--chdir=".length);
    else if (withValue.includes(flag)) end++;
  }
  return { end, dir };
}

function prefix(name: string, argv: string[]): { end: number; dir?: string } {
  switch (name) {
    case "env":
    case "sudo": {
      const options = name === "env"
        ? readOptions(argv, ["-P", "-u", "--unset", "-a", "--argv0"], "-C")
        : readOptions(argv, ["-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-C", "--close-from"], "-D");
      while (/^[a-zA-Z_]\w*=/.test(argv[options.end])) options.end++;
      return options;
    }
    case "timeout": return { end: readOptions(argv, ["-s", "--signal", "-k", "--kill-after"]).end + 1 };
    case "xargs": return readOptions(argv, ["-a", "--arg-file", "-d", "--delimiter", "-I", "-L", "-n", "--max-args", "-P", "--max-procs", "-s", "--max-chars"]);
    case "mise": return { end: argv[1] === "exec" ? argv.indexOf("--", 2) + 1 : 0 };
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

// A -c after a script name is an argument to the script.
function scriptIndex(argv: string[]) {
  const name = basename(argv[0]);
  if (name !== "bash" && name !== "sh") return 0;
  for (let i = 1; argv[i]?.startsWith("-") && argv[i] !== "--"; i++) {
    if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(argv[i])) return i + 1;
    if (/^-[a-zA-Z]*[oO]$/.test(argv[i])) i++;
  }
  return 0;
}

// In bash -c "echo $(date)" the outer shell already ran the substitution.
function substitutions(arg: CommandArgument) {
  if (arg.type !== "Word") return;
  return arg.parts?.flatMap((part) => part.type === "DoubleQuoted" ? [...part.parts] : [part])
    .filter((part) => part.type === "CommandExpansion").map((part) => part.text);
}

function pathWord(word: CommandArgument) {
  if (word.type === "Assignment") return word.text;
  const first = word.parts?.[0];
  const root = first?.type === "DoubleQuoted" ? first.parts[0] : first;
  const expansion = root?.type === "SimpleExpansion" || root?.type === "ParameterExpansion"
    || root?.type === "CommandExpansion";
  return expansion && word.value.startsWith(root.text + "/") ? word.value.slice(root.text.length + 1) : word.value;
}

function taskFiles([program, ...args]: string[]): string[] {
  const name = posix.basename(program);
  if (name === "npx" && args[0] === "tsx") return taskFiles(args);
  if (!/^(?:node|tsx|bun|bash|sh|python[23]?|ruby)$/.test(name)) return program.includes("/") ? [program] : [];
  const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("-")) {
      paths.push(arg);
      break;
    }
    if (/^(-[cep]|--(?:eval|print))(?:=|$)/.test(arg)) break;
    if (name === "node" && arg === "--import" && args[i + 1]) paths.push(args[++i]);
    if (name === "node" && arg.startsWith("--import=")) paths.push(arg.slice("--import=".length));
  }
  return paths;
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
  function visit(node: SyntaxNode, expanded?: string[]) {
    if (node.type === "CommandExpansion" && expanded?.includes(node.text)) return;
    if (source === "hook" && node.type === "Word") paths.push(pathWord(node));
    forEachChild(node, child => visit(child, expanded));
    if (node.type !== "Command" || !node.name) return;
    const words = [node.name, ...node.args];
    const argv = unwrap(words.map(pathWord), (_, [program]) => {
      if (source === "task" && program.includes("/")) paths.push(program);
    });
    const i = scriptIndex(argv);
    if (i && argv[i] !== undefined) {
      visit(parse(argv[i]), substitutions(words[words.length - argv.length + i]));
    } else if (source === "task") {
      paths.push(...taskFiles(argv));
    }
  }
  visit(parse(text));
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
    const i = scriptIndex(argv);
    if (i && argv[i] !== undefined) {
      via.push({ argv: argv.slice(0, i) });
      visit(parse(argv[i]), { cwd, via, args_from_stdin }, substitutions(body[i]));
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
