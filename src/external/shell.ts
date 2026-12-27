import { homedir } from "node:os";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { forEachChild, parse, type CommandArgument, type SyntaxNode } from "unbash";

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
function afterOptions(argv: string[], withValue: string[]) {
  let i = 1;
  while (argv[i]?.startsWith("-")) {
    const flag = argv[i++];
    if (flag === "--") break;
    if (withValue.includes(flag)) i++;
  }
  return i;
}

function prefixLength(name: string, argv: string[]) {
  switch (name) {
    case "env":
    case "sudo": {
      let i = afterOptions(argv, name === "env"
        ? ["-P", "-u", "--unset", "-C", "--chdir", "-a", "--argv0"]
        : ["-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-D", "--chdir", "-C", "--close-from"]);
      while (/^[a-zA-Z_]\w*=/.test(argv[i])) i++;
      return i;
    }
    case "timeout": return afterOptions(argv, ["-s", "--signal", "-k", "--kill-after"]) + 1;
    case "xargs": return afterOptions(argv, ["-a", "--arg-file", "-d", "--delimiter", "-I", "-L", "-n", "--max-args", "-P", "--max-procs", "-s", "--max-chars"]);
    case "mise": return argv[1] === "exec" ? argv.indexOf("--", 2) + 1 : 0;
    case "rtk": return 1;
    default: return 0;
  }
}

// A -c after a script name is an argument to the script.
function scriptIndex(argv: string[]) {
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

function outside(cwd: string, arg: string) {
  const path = relative(process.cwd(), resolve(cwd, arg));
  return path === ".." || path.startsWith(".." + sep) || isAbsolute(path);
}

export function shellInput(text: string, cwd: string) {
  const commands: Command[] = [];
  const problems: string[] = [];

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
    let argv = words.map(argument);
    const via = [...scope.via];
    let { args_from_stdin } = scope;
    for (;;) {
      const name = basename(argv[0]);
      const count = prefixLength(name, argv);
      if (!count || count >= argv.length) break;
      if (name === "xargs") args_from_stdin = true;
      via.push({ argv: argv.slice(0, count) });
      argv = argv.slice(count);
    }

    const body = words.slice(words.length - argv.length);
    const positions = body.flatMap((word, i) => dynamic(word) ? [i] : []);
    const name = basename(argv[0]);
    argv[0] = name;
    if (name === "bash" || name === "sh") {
      const i = scriptIndex(argv);
      if (i && argv[i] !== undefined) {
        via.push({ argv: argv.slice(0, i) });
        visit(parse(argv[i]), { cwd: scope.cwd, via, args_from_stdin }, substitutions(body[i]));
        return;
      }
    }
    const end = argv.indexOf("--");
    const command: Command = {
      argv, cwd: scope.cwd, via, args_from_stdin, dynamic: positions,
      outside: argv.filter((arg, i) => i > 0 && (!arg.startsWith("-") || (end > 0 && i > end)) && outside(scope.cwd, arg)),
    };
    if (name === "git") {
      const i = afterOptions(argv, ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
      command.git = { subcommand: argv[i] ?? "", args: argv.slice(i + 1) };
    }
    commands.push(command);
    if (name === "cd" && via.length === scope.via.length) {
      const i = afterOptions(argv, []);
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
