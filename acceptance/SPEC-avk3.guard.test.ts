// SPEC-avk3：Claude Code と Codex は、ファイルを編集する前に whyline guard を呼ぶ。
// ブランチが検査側か実装側の片方だけに触っているとき、guard は逆の側の編集を止め、理由を返す。
// 防ぐ失敗：検査側と実装側を混ぜた変更（SPEC-2cmn）に、編集を終えてから気づく。
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { test } from "node:test";
import { GOAL, GROUP, KIT, REQ, kitCopy, ledger, makeRepo, pathWithoutCue, pendingMarker } from "./run.ts";

// 実装側（src/）の変更をコミットしたブランチ。状態を変えない場面は、これを使い回す。
const implementation = newBranch();
implementation.commit("src/a.ts");

test("どちらの側にも触っていないブランチは、片方ずつなら編集でき、1 回で両方に触ると止まる", () => {
  // GIVEN main から切ったばかりのブランチ
  const branch = newBranch();
  // THEN どちらの側も編集できる。1 つのパッチで両方に触る編集は止まる
  branch.allows(edit("src/a.ts"));
  branch.allows(edit("rules/a.rq"));
  branch.allows(edit("acceptance/new.test.ts"));
  branch.stops(patch(update("src/a.ts"), update("rules/a.rq")), ["src/a.ts", "rules/a.rq"]);

  // WHEN どちらの側でもないファイルをコミットする
  branch.commit("docs/a.md");
  // THEN 実装側を編集できるまま
  branch.allows(edit("src/a.ts"));
});

test("実装側をコミットしたブランチでは、検査側の編集を止め、パスを理由に出す", async (t) => {
  for (const path of ["rules/a.rq", "rules/new/deep.rq", "ledger/ledger.cue", "acceptance/new.test.ts", "src/auth/b.ts"]) {
    await t.test(path, () => implementation.stops(edit(path), [path]));
  }
  implementation.stops(write("rules/new.rq"), ["rules/new.rq"]);
  implementation.stops(notebook("rules/n.ipynb"), ["rules/n.ipynb"]);
});

test("検査側に触ったブランチでは、コミットの前でも実装側の編集を止める", () => {
  // GIVEN Git が追跡している検査側のファイルを書き換え、まだコミットしていない
  const branch = newBranch();
  branch.change("rules/a.rq");
  // THEN 実装側の編集だけが止まる
  branch.stops(edit("src/a.ts"), ["src/a.ts"]);
  branch.allows(edit("acceptance/new.test.ts"));

  // WHEN 変更を取り消す
  branch.git("checkout", "-q", "--", ".");
  // THEN 実装側を編集できる
  branch.allows(edit("src/a.ts"));

  // WHEN Git がまだ追跡していない検査側のファイルを作る
  branch.change("acceptance/new.test.ts");
  // THEN 実装側の編集が止まる
  branch.stops(edit("src/a.ts"), ["src/a.ts"]);
});

test("main に後から入った変更は、このブランチの変更に数えない。リモートにもつながない", () => {
  const branch = newBranch();
  branch.commit("src/a.ts");
  branch.git("switch", "-q", "main");
  branch.commit("rules/later.rq");
  branch.git("update-ref", "refs/remotes/origin/main", "HEAD");
  branch.git("switch", "-q", "work");
  branch.git("remote", "add", "origin", "https://unreachable.invalid/x.git");

  // main の rules/later.rq も数えると、両方の側に触ったことになり、止まらない。
  branch.stops(edit("rules/a.rq"), ["rules/a.rq"]);
});

test("リンクや .. を通しても、たどった先のファイルで判定する", (t) => {
  // GIVEN 実装側をコミットしたブランチに、検査側のフォルダーとファイルを指すリンクがある
  const branch = newBranch();
  branch.commit("src/a.ts");
  mkdirSync(branch.path("docs/links"), { recursive: true });
  symlinkSync(branch.path("rules"), branch.path("docs/links/r"));
  symlinkSync(branch.path("rules/a.rq"), branch.path("src/link.rq"));
  // THEN リンクや .. を通した編集も止まり、理由にはたどった先のパスが出る
  branch.stops(edit("docs/links/r/a.rq"), ["rules/a.rq"]);
  branch.stops(write("docs/links/r/new.rq"), ["rules/new.rq"]);
  branch.stops(edit("src/link.rq"), ["rules/a.rq"]);
  branch.stops(edit(`${branch.dir}/src/../rules/a.rq`), ["rules/a.rq"]);

  // WHEN エージェントが、リポジトリそのものをリンクから開く
  const opened = `${branch.dir}-link`;
  symlinkSync(branch.dir, opened);
  t.after(() => rmSync(opened, { force: true }));
  // THEN 検査側の編集は、同じように止まる
  branch.stops(edit(join(opened, "rules/a.rq")), ["rules/a.rq"], { cwd: opened });
  branch.stops(edit(join(opened, "rules/a.rq")), ["rules/a.rq"]);
  branch.stops(patch(update("rules/a.rq")), ["rules/a.rq"], { cwd: opened });
});

test("Codex のパッチは、中に書かれたファイルを 1 つずつ判定する", () => {
  // どちらの側でもないファイルが先にあっても、止める編集のパスは全部理由に出す。
  implementation.stops(
    patch(update("docs/a.md"), update("rules/other.rq"), "*** Add File: rules/b.rq", "+x", "*** Delete File: rules/a.rq"),
    ["rules/other.rq", "rules/b.rq", "rules/a.rq"],
  );
  implementation.stops(patch("*** Update File: src/a.ts", "*** Move to: rules/moved.ts", "@@", "-", "+x"), ["rules/moved.ts"]);
  // Codex のパスは、フックが動いたフォルダーから数える。
  implementation.stops(patch(update("../rules/a.rq")), ["rules/a.rq"], { cwd: implementation.path("src") });
  // 追加する行の中にある「*** Update File」は、ファイルの指定ではない。
  implementation.allows(patch("*** Update File: src/a.ts", "@@", "-", "+*** Update File: rules/a.rq"));
});

test("実装側のブランチは、実装待ちの印を消せるが、書き換えられない（REQ-8nye）", () => {
  // GIVEN 実装待ちの印がある、実装側をコミットしたブランチ
  const MARKER = "ledger/pending/REQ-0001.cue";
  const branch = newBranch();
  branch.commit("src/a.ts");
  // THEN 印を消す編集は通り、書き換える編集は止まる
  branch.allows(patch(`*** Delete File: ${MARKER}`));
  branch.stops(patch(update(MARKER)), [MARKER]);

  // WHEN 印を消し、まだコミットしない
  rmSync(branch.path(MARKER));
  // THEN 実装側のブランチのままなので、検査側の編集は止まる
  branch.stops(edit("rules/a.rq"), ["rules/a.rq"]);

  // WHEN コミットする THEN 同じように止まる
  branch.commit("src/a.ts");
  branch.stops(edit("rules/a.rq"), ["rules/a.rq"]);
});

test("検査側のファイルを編集しない操作は止めない", () => {
  implementation.stops(edit("rules/a.rq"), ["rules/a.rq"]);

  implementation.allows(patch(
    update("src/a.ts"),
    "*** Add File: src/new.ts", "+x",
    update("docs/a.md"), // どちらの側でもない
    "*** Add File: unclassified.txt", "+x", // 分類がない
  ));
  implementation.allows(write(join(tmpdir(), "outside.txt")));
  implementation.allows({ tool_name: "Bash", tool_input: { command: "cat rules/a.rq" } });
  implementation.allows({ tool_name: "Read", tool_input: { file_path: implementation.path("rules/a.rq") } });
});

test("もう両方の側に触ったブランチでは、元に戻せるように、どちらの編集も止めない", () => {
  // GIVEN 実装側だけをコミットしたブランチ
  const branch = newBranch();
  branch.commit("src/a.ts");
  // THEN 検査側の編集は止まる
  branch.stops(edit("rules/a.rq"), ["rules/a.rq"]);

  // WHEN 検査側もコミットする
  branch.commit("rules/a.rq");
  // THEN どちらの側も編集できる
  branch.allows(edit("src/a.ts"));
  branch.allows(edit("rules/a.rq"));
});

test("分類を 1 つも書いていなければ、何も止めない", () => {
  // GIVEN 分類を書いてあり、実装側をコミットしたブランチ
  const branch = newBranch();
  branch.commit("src/a.ts");
  // THEN 検査側の編集は止まる
  branch.stops(edit("rules/a.rq"), ["rules/a.rq"]);

  // WHEN 分類をすべて消してコミットする
  branch.change("ledger/paths.cue", ledger());
  branch.change("ledger/more.cue", ledger());
  branch.commit("src/a.ts");
  // THEN 同じ編集が止まらない
  branch.allows(edit("rules/a.rq"));
});

test("whyline 自身のリポジトリでも、フックの設定から guard が呼ばれ、止めた理由がエージェントに届く", async (t) => {
  // GIVEN 実装側に触った、whyline 自身のリポジトリの複製
  const kit = kitCopy(t);
  writeFileSync(join(kit, "src/new.ts"), "// changed\n");

  for (const [settings, call] of [
    [".claude/settings.json", edit],
    [".claude/settings.json", write],
    [".claude/settings.json", notebook],
    [".codex/hooks.json", (path: string) => patch(`*** Add File: ${path}`, "+x")],
  ] as const) {
    await t.test(`${settings} の ${call("").tool_name}`, () => {
      // WHEN 検査側のファイルを編集する THEN 止まり、理由にパスが出る
      const denial = runHook(kit, settings, call(join(kit, "acceptance/new.ts")));
      assert.notEqual(denial, "", "止めた理由が届くはず");
      const { permissionDecision, permissionDecisionReason } = JSON.parse(denial).hookSpecificOutput;
      assert.equal(permissionDecision, "deny");
      assert.ok(permissionDecisionReason.includes("acceptance/new.ts"), permissionDecisionReason);

      // WHEN リポジトリの外のファイルを編集する THEN 止まらない
      assert.equal(runHook(kit, settings, call(join(tmpdir(), "outside"))), "");
    });
  }
});

// ---- 準備と操作 ----

type Call = { tool_name: string; tool_input: Record<string, string> };

// Claude Code の 3 つのツール。リポジトリの中のパスで書き、送るときに絶対パスにする。
function edit(file_path: string): Call {
  return { tool_name: "Edit", tool_input: { file_path, old_string: "a", new_string: "b" } };
}
function write(file_path: string): Call {
  return { tool_name: "Write", tool_input: { file_path, content: "x" } };
}
function notebook(notebook_path: string): Call {
  return { tool_name: "NotebookEdit", tool_input: { notebook_path, new_source: "x" } };
}

/** Codex のパッチ。パスは、フックが動いたフォルダーからの相対パスのまま送る。 */
function patch(...parts: (string | string[])[]): Call {
  const command = ["*** Begin Patch", ...parts.flat(), "*** End Patch"].join("\n");
  return { tool_name: "apply_patch", tool_input: { command } };
}
/** パッチの中で、1 つのファイルを書き換える部分。 */
function update(path: string): string[] {
  return [`*** Update File: ${path}`, "@@", "-", "+x"];
}

/** 検査側は rules/ ledger/ acceptance/ src/auth/、実装側は src/ のリポジトリで、main から切ったばかりのブランチ。 */
function newBranch() {
  const dir = makeRepo({
    "ledger/ledger.cue": ledger(GOAL, REQ, GROUP),
    "ledger/paths.cue": ledger(
      `paths: "ledger/": "contract"`,
      `paths: "acceptance/": "contract"`,
      `paths: "rules/": "check"`,
      `paths: "src/": "impl"`,
      `paths: "docs/": "free"`,
    ),
    // 分類は、ledger/ のどのファイルに書いてもよい。
    "ledger/more.cue": ledger(`paths: "src/auth/": "hard"`),
    "ledger/pending/REQ-0001.cue": pendingMarker("REQ-0001"),
    "rules/a.rq": "\n",
    "src/a.ts": "\n",
    "src/auth/b.ts": "\n",
    "docs/a.md": "\n",
  });
  const git = (...args: string[]) => {
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: dir });
  };
  const change = (path: string, body = "// changed\n") => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  git("switch", "-qc", "work");
  return {
    dir, git, change,
    path: (path: string) => join(dir, path),
    commit(path: string) {
      change(path);
      git("add", "-A");
      git("commit", "-qm", "change");
    },
    /** guard が編集を止め、理由に paths を全部出す。 */
    stops(call: Call, paths: string[], { cwd = dir } = {}) {
      const { stdout, label } = guard(cwd, absolute(dir, call));
      assert.notEqual(stdout, "", `止まるはず：${label}`);
      const { permissionDecisionReason: reason, ...answer } = JSON.parse(stdout).hookSpecificOutput;
      assert.deepEqual(answer, { hookEventName: "PreToolUse", permissionDecision: "deny" }, label);
      for (const path of paths) assert.ok(reason.includes(path), `理由に ${path} がない：${reason}\n${label}`);
    },
    /** guard が何も出力しない。「許可」と答えると、エージェントが利用者に確認しなくなる。 */
    allows(call: Call) {
      const { stdout, label } = guard(dir, absolute(dir, call));
      assert.equal(stdout, "", `止まらないはず：${label}`);
    },
  };
}

/** Claude Code と同じく、パスを絶対パスにする。 */
function absolute(dir: string, { tool_name, tool_input }: Call): Call {
  const entries = Object.entries(tool_input).map(([key, value]) =>
    [key, key.endsWith("_path") && !isAbsolute(value) ? join(dir, value) : value]);
  return { tool_name, tool_input: Object.fromEntries(entries) };
}

function guard(cwd: string, call: Call) {
  const input = {
    session_id: "s", transcript_path: null, cwd, permission_mode: "default", hook_event_name: "PreToolUse", tool_use_id: "u", ...call,
  };
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(KIT, "src/main.ts"), "guard"], {
    cwd, encoding: "utf8", timeout: 60_000, input: JSON.stringify(input),
  });
  const label = `${call.tool_name} ${JSON.stringify(call.tool_input)}\n${stderr}`;
  assert.equal(status, 0, label);
  return { stdout, label };
}

/**
 * 設定ファイルに書かれたフックのコマンドを、エージェントと同じように動かし、標準出力を返す。
 * エージェントのシェルでは mise が有効とは限らないので、node と cue が PATH にない場合も同じ答えになることを確かめる。
 */
function runHook(kit: string, settings: string, call: Call): string {
  type Group = { matcher?: string; hooks: { command: string }[] };
  const groups: Group[] = JSON.parse(readFileSync(join(KIT, settings), "utf8")).hooks.PreToolUse ?? [];
  const commands = groups
    .filter(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(call.tool_name))
    .flatMap(({ hooks }) => hooks.map(({ command }) => command))
    .filter((command) => /\bguard\b/.test(command));
  assert.equal(commands.length, 1, `${settings} は ${call.tool_name} で guard を 1 回だけ呼ぶはず`);

  const cwd = join(kit, "src"); // エージェントは下のフォルダーで始めることがある
  const [answer, withoutTools] = [process.env.PATH, pathWithoutCue("mise", "readlink", "sh")].map((PATH) => {
    const { status, stdout, stderr } = spawnSync("sh", ["-c", commands[0]], {
      cwd, encoding: "utf8", env: { ...process.env, PATH, CLAUDE_PROJECT_DIR: kit, MISE_TRUSTED_CONFIG_PATHS: kit },
      input: JSON.stringify({ cwd, hook_event_name: "PreToolUse", ...call }),
    });
    assert.deepEqual({ status, stderr }, { status: 0, stderr: "" }, `PATH=${PATH}`);
    return stdout;
  });
  assert.equal(withoutTools, answer, "node と cue が PATH になくても、同じ答えのはず");
  return answer;
}
