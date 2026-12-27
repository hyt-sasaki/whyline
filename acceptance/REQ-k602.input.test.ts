// REQ-k602: the shape of the JSON that whyline guard passes to the project's rules as input.
// The policy denies everything with the whole input as the reason, so the shape is seen from outside.
// One test on purpose: while REQ-k602 is pending, every pending test must fail.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { each, guard, product, reason } from "./shell.ts";

test("決まりに渡す input は、読み解いたコマンドを決めた項目で並べる", async (t) => {
  const cwd = product(t, { "echo.rego": "package policy\n\ndeny contains json.marshal(input)\n" });
  const [parent, name] = [dirname(cwd), basename(cwd)];
  const command = (argv: string[], rest: object = {}) =>
    ({ argv, cwd, via: [], args_from_stdin: false, dynamic: [], outside: [], ...rest });
  const cases: [string, object[]][] = [
    ["mise exec -- xargs git clean -fd", [command(["git", "clean", "-fd"], {
      via: [{ argv: ["mise", "exec", "--"] }, { argv: ["xargs"] }], args_from_stdin: true, git: { subcommand: "clean", args: ["-fd"] },
    })]],
    ["env X=1 /usr/bin/git -C . reset --hard", [command(["git", "-C", ".", "reset", "--hard"], {
      via: [{ argv: ["env", "X=1"] }], git: { subcommand: "reset", args: ["--hard"] },
    })]],
    [`bash -c 'cd .. && rm -rf outside ${name}/in'`, [
      command(["cd", ".."], { via: [{ argv: ["bash", "-c"] }], outside: [".."] }),
      command(["rm", "-rf", "outside", `${name}/in`], { cwd: parent, via: [{ argv: ["bash", "-c"] }], outside: ["outside"] }),
    ]],
    ["git $c --hard", [command(["git", "$c", "--hard"], { dynamic: [1], git: { subcommand: "$c", args: ["--hard"] } })]],
  ];
  const input = async (text: string, from = cwd) => JSON.parse(reason(await guard(from, text), text) ?? assert.fail(`not evaluated: ${text}`));
  await each(cases, async ([text, commands]) => {
    assert.deepEqual(await input(text), { version: 1, tool: "shell", text, commands, problems: [] });
  });

  // The agent may be in a subdirectory: paths start there, and outside still means outside the repository.
  const src = join(cwd, "src");
  mkdirSync(src);
  assert.deepEqual((await input("rm -rf ../docs ../../x", src)).commands, [command(["rm", "-rf", "../docs", "../../x"], { cwd: src, outside: ["../../x"] })]);

  // An unfinished command: what can be read is passed on, with a reason in free words.
  const text = "if true; then git status";
  const { problems, ...rest } = await input(text);
  assert.deepEqual(rest, {
    version: 1, tool: "shell", text,
    commands: [command(["true"]), command(["git", "status"], { git: { subcommand: "status", args: [] } })],
  });
  assert.ok(problems.length > 0 && problems.every((problem: unknown) => typeof problem === "string" && problem !== ""), JSON.stringify(problems));
});
