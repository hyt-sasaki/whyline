import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { github, repo } from "./api.ts";

test("GitHub の読み取りに失敗すると、読んだ場所と、HTTP の番号か時間切れを出し、gh の出力は出さない", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "whyline-gh-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  });
  process.env.PATH = `${bin}:${path}`;
  const gh = (script: string) => {
    writeFileSync(join(bin, "gh"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, "gh"), 0o755);
  };
  const message = (target: string, reason: string) => `GitHub の GET ${target} に失敗しました${reason}。対象と権限を確認し、再実行してください。`;

  gh("echo 'gh: 応答の中身 (HTTP 502)' >&2; exit 1");
  assert.throws(() => github("GET", ""), { message: message(`repos/${repo}`, "（HTTP 502）") });
  gh("echo 'gh: 応答の中身 (HTTP 403)' >&2; exit 1");
  assert.throws(() => github("GET", "pulls/1"), { message: message(`repos/${repo}/pulls/1`, "（HTTP 403）") });
  gh("echo '応答の中身' >&2; exit 1");
  assert.throws(() => github("GET", ""), { message: message(`repos/${repo}`, "") });
  gh("exec sleep 5");
  assert.throws(() => github("GET", "", undefined, 100), { message: message(`repos/${repo}`, "（0.1 秒で時間切れ）") });
});
