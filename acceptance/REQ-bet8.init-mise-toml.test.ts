// REQ-bet8：whyline init が置く mise.toml は、init を実行した whyline と同じバージョンを GitHub Release から入れる。
// 証明を確認できないファイルを入れない設定と、その設定が使える mise の下限も書く。
// ここでは mise.toml に書かれた値を、mise に読ませて確かめる。mise が値のとおりに止まることは、#633 で本物の Release を使って試した。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import { KIT, cliCopy, makeRepo } from "../test-support/run.ts";

// まだどこにも書かれていないバージョン。雛形に値を書き写していれば、ここで食い違う。
const CLI = "1.4.0";
// attestations_since（これ以降のバージョンは GitHub の証明が要る）が使える最初の mise。
const FIRST_MISE_WITH_ATTESTATIONS = "2026.12.3";
// github: は、GitHub Release のファイルを入れるという指定。
const TOOL = 'tools.github:hyt-sasaki/whyline';

let repo = "";

before(() => {
  const kit = cliCopy();
  const manifest = JSON.parse(readFileSync(join(KIT, "package.json"), "utf8")) as object;
  writeFileSync(join(kit, "package.json"), JSON.stringify({ ...manifest, version: CLI }));
  repo = makeRepo({ "README.md": "\n" });
  const init = spawnSync(process.execPath, [join(kit, "src/main.ts"), "init"], { cwd: repo, encoding: "utf8", timeout: 60_000 });
  assert.equal(init.status, 0, init.stderr);
});

test("init を実行した whyline と同じバージョンを、GitHub Release から入れる", () => {
  assert.equal(written(`${TOOL}.version`), CLI);
});

test("入れるバージョンには GitHub の証明が要る", () => {
  const since = written(`${TOOL}.attestations_since`);

  assert.ok(!isOlder(CLI, since), `${since} より前の ${CLI} は、証明がなくても入ってしまう`);
});

test("証明の設定が使えない古い mise を、必要なバージョンを示して止める", () => {
  const needed = written("min_version");

  assert.ok(!isOlder(needed, FIRST_MISE_WITH_ATTESTATIONS), `min_version が ${needed} では、設定を知らない mise が通る`);
});

// ---- 読み取り ----

/** mise.toml に書かれた値。 */
function written(key: string): string {
  const { status, stdout, stderr } = spawnSync("mise", ["config", "get", "-f", "mise.toml", key], {
    cwd: repo, encoding: "utf8", timeout: 60_000, env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: repo },
  });
  assert.equal(status, 0, `${key} がない：\n${stderr}`);
  return stdout.trim();
}

/** 数字を左から比べて、a が b より前のバージョンか。 */
function isOlder(a: string, b: string): boolean {
  for (const version of [a, b]) assert.match(version, /^\d+\.\d+\.\d+$/);
  return a.localeCompare(b, "en", { numeric: true }) < 0;
}
