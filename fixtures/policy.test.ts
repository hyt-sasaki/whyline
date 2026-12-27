import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "..");

test("rules/policy/ の推奨の決まりは、止めるコマンドだけを拒否する", () => {
  const { status, stdout, stderr } = spawnSync("opa", ["test", "rules/policy", "fixtures/policy"], { cwd: root, encoding: "utf8", timeout: 60_000 });
  assert.equal(status, 0, stdout + stderr);
});

// 旗の読み方を決まりの側に書き直しているので、読み違えを例の一覧だけでは見つけられない。
// 旗の組み合わせを本物の git で動かし、害が出たものを決まりがすべて拒否することを確かめる。
test("git の推奨の決まりは、本物の git で害が出る旗の組み合わせをすべて拒否する", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "whyline-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo");
  const remote = join(dir, "remote.git");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
  const run = (cwd: string, args: string[]) => spawnSync("git", args, { cwd, env, encoding: "utf8", input: "" });
  const git = (cwd: string, ...args: string[]) => {
    const { status, stdout, stderr } = run(cwd, args);
    assert.equal(status, 0, `git ${args.join(" ")}: ${stderr}`);
    return stdout.trim();
  };
  const commit = (message: string) => git(repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", message);

  /** git が受け取る長い旗と、その途中までの書き方。旗は git に尋ねるので、版が変わって増えたものも入る。 */
  const long = (subcommand: string) => {
    const names = git(repo, subcommand, "--git-completion-helper-all").split(/\s+/).filter((name) => name.startsWith("--") && name !== "--").map((name) => name.replace(/=$/, ""));
    const written = new Set(names.flatMap((name) => Array.from({ length: name.length - 2 }, (_, i) => name.slice(0, i + 3))));
    // 2 つ以上の旗に当てはまる書き方は、git がエラーにする。
    return [...written].filter((flag) => names.includes(flag) || names.filter((name) => name.startsWith(flag)).length === 1);
  };
  const pairs = (flags: string[]) => flags.flatMap((a) => flags.map((b) => [a, b]));
  const missed = (rule: string, subcommand: string, cases: string[][], harms: (args: string[]) => boolean) => {
    const harmful = cases.filter(harms);
    assert.ok(harmful.length > 0, `${rule}: no case did harm`);
    const input = join(dir, "cases.json");
    writeFileSync(input, JSON.stringify({ cases: harmful.map((args) => ({ commands: [{ argv: ["git", subcommand, ...args], outside: [], git: { subcommand, args } }] })) }));
    const { status, stdout, stderr } = spawnSync("opa", ["eval", "-f", "json", "-d", "rules/policy", "-d", input,
      `[n | some c in data.cases; n := count(data.whyline.shell.${rule}) with input as c]`], { cwd: root, encoding: "utf8" });
    assert.equal(status, 0, stdout + stderr);
    const denied = (JSON.parse(stdout) as { result: { expressions: { value: number[] }[] }[] }).result[0].expressions[0].value;
    assert.equal(denied.length, harmful.length);
    return harmful.filter((_, i) => denied[i] === 0).map((args) => `git ${subcommand} ${args.join(" ")}`);
  };

  git(dir, "init", "-q", "-b", "main", repo);
  git(dir, "init", "-q", "--bare", remote);
  git(remote, "config", "receive.advertisePushOptions", "true");
  git(repo, "remote", "add", "origin", remote);
  const tracked = join(repo, "tracked");
  writeFileSync(tracked, "old\n");
  git(repo, "add", "tracked");
  commit("base");

  const junk = join(repo, "junk");
  const clean = [...long("clean").map((flag) => [flag]), ...pairs(["-n", "-e", "-en", "-ne", "-fe", "--exclude", "--exc", "--dry-run", "--no-dry-run", "--", "x"])]
    .flatMap((flags) => [["-f", ...flags], [...flags, "-f"]]);
  assert.deepEqual(missed("git_clean", "clean", clean, (args) => {
    writeFileSync(junk, "");
    run(repo, ["clean", ...args]);
    return !existsSync(junk);
  }), []);
  rmSync(junk, { force: true });

  assert.deepEqual(missed("git_reset_hard", "reset", long("reset").flatMap((flag) => [[flag], ["-q", flag]]), (args) => {
    writeFileSync(tracked, "edited\n");
    run(repo, ["reset", ...args]);
    return readFileSync(tracked, "utf8") === "old\n";
  }), []);
  git(repo, "reset", "-q", "--hard");

  // リモートだけにある commit が消えたら、強制 push になっている。
  commit("only on the remote");
  git(repo, "push", "-q", "origin", "main");
  const old = git(repo, "rev-parse", "HEAD");
  git(repo, "reset", "-q", "--hard", "HEAD~1");
  commit("replacement");
  const replacement = git(repo, "rev-parse", "HEAD");
  const remoteMain = join(remote, "refs/heads/main");
  const push = [...long("push").filter((flag) => !flag.startsWith("--force-")).flatMap((flag) => [[flag, "origin", "main"], [flag, "origin"]]),
    ...pairs(["-f", "-fohello", "-of", "-o", "-qf", "-u", "--force", "--no-force", "--"]).map((flags) => [...flags, "origin", "main"]), ["origin", "+main"], ["--", "origin", "+main"]];
  assert.deepEqual(missed("git_force_push", "push", push, (args) => {
    writeFileSync(remoteMain, `${old}\n`);
    run(repo, ["push", ...args]);
    return existsSync(remoteMain) && readFileSync(remoteMain, "utf8").trim() === replacement;
  }), []);
});
