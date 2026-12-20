import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = "hyt-sasaki/whyline";
const sha = /^[0-9a-f]{40}$/;

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function pullRef(endpoint: string): { base: string; head: string } {
  const [base, head] = execFileSync("gh", ["api", endpoint, "--jq", "[.base.sha, .head.sha] | @tsv"], {
    encoding: "utf8", timeout: 30_000,
  }).trim().split("\t");
  if (!sha.test(base) || !sha.test(head)) throw new Error("PR の base と head を確認できません。");
  return { base, head };
}

function checkHtml(snapshot: string, base: string, head: string): void {
  const check = (...args: string[]) => spawnSync("mise", ["run", "explainer:check", "--", snapshot, ...args], {
    encoding: "utf8", timeout: 120_000,
  });
  let result = check();
  if (result.status === 1 && result.stderr.includes("依存の地図を照合するには --deps <base> <head> を指定してください")) {
    result = check("--deps", git("merge-base", base, head), head);
  }
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("explainer の検査が通らなかったため、載せませんでした。");
}

function put([pr, name, file, ...extra]: string[]): void {
  if (!/^[1-9][0-9]*$/.test(pr) || !/^[a-z0-9][a-z0-9-]*$/.test(name) || !file || extra.length) {
    throw new Error("使い方: mise run artifacts:put -- <PR 番号> <名前> <ファイル>");
  }
  const endpoint = `repos/${repo}/pulls/${pr}`;
  const { base, head } = pullRef(endpoint);
  if (git("rev-parse", "HEAD") !== head) throw new Error("手元の HEAD が PR の head と違うため、載せませんでした。");

  const dir = mkdtempSync(join(tmpdir(), "whyline-artifacts-"));
  try {
    const explainer = name === "explainer";
    const body = readFileSync(file, "utf8");
    const snapshot = join(dir, explainer ? "explainer.html" : "artifact.md");
    writeFileSync(snapshot, body);
    if (explainer) {
      checkHtml(snapshot, base, head);
      writeFileSync(snapshot, `${body}\n<!-- explainer-check: ok ${head} -->\n`);
    }

    const current = pullRef(endpoint);
    if (current.head !== head || current.base !== base) {
      throw new Error("検査中に PR の base または head が更新されたため、載せませんでした。");
    }
    execFileSync("gh", ["api", "-X", "PUT", `${endpoint}/artifacts/${name}`,
      "-f", `type=${explainer ? "embedded_html" : "generic"}`, "-F", `body=@${snapshot}`,
      "-f", `commit_oid=${head}`, "--jq", "[.name,.commit_oid]|@tsv"], { stdio: "inherit", timeout: 30_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  put(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
