// REQ-b8mt: the kit ships four recommended rules, and a project chooses each one with a line in policy/.
// The guard reads the rules' bodies from the kit. fixtures/policy checks the rules on their own; here each shell form
// goes through whyline guard. One test on purpose: while REQ-b8mt is pending, every pending test must fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chosen, each, guard, product, reason } from "./shell.ts";

const denied = {
  git_force_push: [
    "git push --force", "git push -f", "git push origin main --force", "git push origin +main", "git -C . push --force",
    "rtk git push --force",
  ],
  git_reset_hard: [
    "git reset --hard HEAD~1", "git reset --quiet --hard", "git -c core.pager=cat reset --hard", "/usr/bin/git reset --hard",
    // Inside other commands.
    "if true; then git reset --hard; fi", "echo $(git reset --hard)", "X=1 git reset --hard", "bash -c 'git reset --hard'",
    "export X=1; git reset --hard", "bash -euo pipefail -c 'git reset --hard'",
    // Behind a prefix. "-" means -i, and -P takes a value (macOS and BSD).
    "env - git reset --hard", "env -P /usr/bin git reset --hard", "timeout 5 git reset --hard",
  ],
  git_clean: ["git clean -fd", "xargs git clean -fd", "sudo -u root git clean -fd"],
  rm_rf_outside: [
    "rm -rf ../outside", "rm -r -f ../outside", "cd .. && rm -rf outside", "(cd /tmp && rm -rf child)",
    // An unquoted ~ and a cd without arguments mean the home directory.
    "rm -rf ~/outside", "cd ~ && rm -rf outside", "cd && rm -rf outside",
    // A prefix can move the command, too.
    "env -C .. rm -rf outside", "env --chdir=.. rm -rf outside",
  ],
};
const allowed = [
  "git push origin topic", "git push --force-with-lease", "git reset --soft HEAD", "git clean -n", "rm -rf node_modules",
  // The words of a dangerous command, not run as one.
  "echo 'git push --force'", "git commit -m 'git reset --hard を禁止する'", "cat <<'EOF'\ngit reset --hard\nEOF",
  // A cd inside parentheses ends with them.
  "(cd /tmp); rm -rf child",
  // The move ends with the prefixed command.
  "env -C .. ls; rm -rf inside",
  // A quoted ~ is a name like any other.
  "rm -rf '~/inside'",
];

async function expectAllowed(dir: string, policy: string, commands: string[]) {
  const script = commands.join("\n");
  try {
    const said = reason(await guard(dir, script), `${policy}: ${script}`);
    assert.equal(said, undefined, `${policy}: denied together: ${script}\n${said}`);
  } catch (error) {
    // A denial need not name the command. Locate it without losing a failure unique to the script.
    for (const command of commands) {
      const label = `${policy}: ${command}`;
      const said = reason(await guard(dir, command), label);
      assert.equal(said, undefined, `should pass: ${label}\n${said}`);
    }
    throw error;
  }
}

test("推奨の4つのルールは選んだものだけが働き、env や bash -c 経由でも対象のコマンドを止める", async (t) => {
  const rules = Object.entries(denied);
  const all = product(t, { "shell.rego": chosen(...Object.keys(denied)) });
  // Learn each rule's message from the CLI with just that rule enabled.
  const selected = await Promise.all(rules.map(async ([name, commands]) => {
    const one = product(t, { "shell.rego": chosen(name) });
    const label = `${name}: ${commands[0]}`;
    const message = reason(await guard(one, commands[0]), label);
    assert.ok(message, `should be denied: ${label}`);
    await expectAllowed(one, name, rules.filter(([other]) => other !== name).map(([, [command]]) => command));
    return { name, commands, message };
  }));

  // OPA returns a set. Use each distinct reason at most once per script, with cd cases last.
  assert.equal(new Set(selected.map(({ message }) => message)).size, rules.length,
    selected.map(({ name, message }) => `${name}: ${message}`).join("\n"));
  const rounds = Math.max(...selected.map(({ commands }) => commands.length));
  await each(Array.from({ length: rounds }, (_, i) => i), async (i) => {
    const batch = selected.filter(({ commands }) => i < commands.length);
    const script = batch.map(({ commands }) => commands[i]).join("\n");
    const reasons = reason(await guard(all, script), script)?.split("\n");
    for (const { name, commands, message } of batch) {
      assert.ok(reasons?.includes(message), `missing ${name} for ${commands[i]}: ${reasons?.join("\n")}`);
    }
  });

  await expectAllowed(all, "all rules", allowed);
  // Keep the incomplete command alone so another line cannot complete it.
  const partial = "if true; then git status";
  assert.equal(reason(await guard(all, partial), partial), undefined, `should pass: ${partial}`);
});
