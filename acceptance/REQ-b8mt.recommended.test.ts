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
  // Only a part can be read, and that part is safe.
  "if true; then git status",
];

test("推奨の 4 つは、選んだものだけが効き、前置きや入れ子の中のコマンドも止める", async (t) => {
  const names = Object.keys(denied);
  const all = product(t, { "shell.rego": chosen(...names) });
  await each(Object.values(denied).flat(), async (command) => {
    assert.notEqual(reason(await guard(all, command), command), undefined, `should be denied: ${command}`);
  });
  await each(allowed, async (command) => {
    assert.equal(reason(await guard(all, command), command), undefined, `should pass: ${command}`);
  });
  // Each name denies its own command, and only that one.
  await each(names, async (name) => {
    const one = product(t, { "shell.rego": chosen(name) });
    for (const [other, [command]] of Object.entries(denied)) {
      const said = reason(await guard(one, command), `${name}: ${command}`);
      assert.equal(said !== undefined, other === name, `${name}: ${command}: ${said}`);
    }
  });
});
