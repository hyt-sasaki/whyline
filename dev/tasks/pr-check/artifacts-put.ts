import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerGuide, formatPair, samePairs, unansweredPairs } from "./same-values.ts";
import { lostNames } from "./summary-diff.ts";
import { gitOutput, mergeBase } from "../../modules/external/git.ts";
import { github, pullShas, putArtifact, repo } from "../../modules/github/api.ts";
import { digestProblems } from "../../modules/issue-pr/public.ts";
import type { ExplainerReport } from "./explainer-check.ts";
import { readPull, sha, type GitHubPull } from "../../modules/github/responses.ts";

const maxUrlBytes = 150;

function checkUrls(body: string): void {
  const problems: string[] = [];
  for (const [index, line] of body.split(/\r\n?|\n/).entries()) {
    // GitHub は閉じかっこやタグの後ろも、次の空白まで一緒に数える。
    for (const [segment] of line.matchAll(/https?:\/\/\S*/gi)) {
      const bytes = Buffer.byteLength(segment);
      if (bytes > maxUrlBytes) problems.push(`${index + 1} 行目（${bytes} バイト）`);
    }
  }
  if (problems.length) {
    throw new Error(`URL の始まりから次の空白までが UTF-8 で ${maxUrlBytes} バイトを超えています。\n` +
      `${problems.join("\n")}\nリンクの後ろに空白を入れてください。URL 自体が長ければ短くしてください。`);
  }
}

function pullRef(endpoint: string): { base: string; head: string } {
  const [base, head] = pullShas(endpoint);
  if (!sha.test(base) || !sha.test(head)) throw new Error("PR の base と head を確認できません。");
  return { base, head };
}

function checkFixes(pr: string, fixes: string[]): void {
  const read = (number: string) => readPull(github, number);
  let current: GitHubPull | undefined;
  for (const number of fixes) {
    const label = `直す PR：#${number}`;
    if (number === pr) throw new Error(`${label} はこの PR 自身です。別の PR を指定してください。`);
    let fix: GitHubPull;
    try {
      fix = read(number);
    } catch (error) {
      throw new Error(`${label} を確認できません。Issue と PR の番号を取り違えていないか確認してください。\n${String(error)}`);
    }
    if (fix.number !== Number(number) || !(fix.state === "open" || typeof fix.merged_at === "string")) {
      throw new Error(`${label} には、開いているかマージ済みの PR を指定してください。`);
    }
    if (fix.base.ref === "main") continue;
    // 何段上でも、同じ Stack の中で位置が大きければこの PR の上にある。
    current ??= read(pr);
    const stack = current.stack;
    if (!stack || !stack.id || fix.stack?.id !== stack.id || !(fix.stack.position > stack.position)) {
      throw new Error(`${label} には、この PR の上に積んだ PR か main から出した PR を指定してください。`);
    }
  }
}

function checkHtml(snapshot: string, base: string, head: string): ExplainerReport {
  const report = snapshot + ".json";
  const check = (...args: string[]) => spawnSync("mise", ["run", "explainer:check", "--", snapshot, "--report", report, ...args], {
    encoding: "utf8", timeout: 120_000,
  });
  let result = check();
  if (result.status === 1 && result.stderr.includes("依存の地図を照合するには --deps <base> <head> を指定してください")) {
    result = check("--deps", mergeBase(base, head), head);
  }
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("explainer の検査が通らなかったため、載せませんでした。");
  return JSON.parse(readFileSync(report, "utf8")) as ExplainerReport;
}

function checkSameValues(html: string, base: string, head: string): void {
  const missing = unansweredPairs(html, samePairs(base, head));
  if (!missing.length) return;
  throw new Error(`同じ値を 2 つのファイルに書いた組のうち、explainer に答えのないものが ${missing.length} 件あるため、載せませんでした。\n` +
    `${missing.map(formatPair).join("\n")}\n${answerGuide}`);
}

/** 管理者は、PR の本文の「要点」とページの図を合わせて読む。片方が足りないページは載せない。 */
function checkDigest(pr: string, figure: ExplainerReport["figure"]): void {
  if (!figure) return;
  const problems = digestProblems(readPull(github, pr).body, figure);
  if (problems.length) throw new Error(`${problems.join("\n")}\nPR の本文の「要点」が足りないため、載せませんでした。`);
}

/** 管理者は「要点」の図を見て決める。できなくなった検査が図にないと、気づかないままマージされる。 */
function checkLost(shown: string[], base: string, head: string): void {
  const tidy = (names: string[]) => names.map(name => name.replace(/\s+/g, " ").trim());
  const inFigure = new Set(tidy(shown));
  const missing = tidy(lostNames(base, head)).filter(name => !inFigure.has(name));
  if (!missing.length) return;
  throw new Error(`消した、飛ばした、隠した検査のうち、「要点」の図の「検査」の段に赤い名前がないものが ${missing.length} 件あるため、載せませんでした。\n` +
    `${missing.map(name => `- ${name}`).join("\n")}\n` +
    "mise run summary:diff -- <base> <head> --map が出す名前を、1 つずつ class が gone の要素に入れたまま、「検査」の段に残してください。");
}

function put([pr, name, file, ...extra]: string[]): void {
  if (!/^[1-9][0-9]*$/.test(pr) || !/^[a-z0-9][a-z0-9-]*$/.test(name) || !file || extra.length) {
    throw new Error("使い方: mise run artifacts:put -- <PR 番号> <名前> <ファイル>");
  }
  const body = readFileSync(file, "utf8");
  checkUrls(body);
  const endpoint = `repos/${repo}/pulls/${pr}`;
  const { base, head } = pullRef(endpoint);
  if (gitOutput(["rev-parse", "HEAD"]).trim() !== head) throw new Error("手元の HEAD が PR の head と違うため、載せませんでした。");

  const dir = mkdtempSync(join(tmpdir(), "whyline-artifacts-"));
  try {
    const explainer = name === "explainer";
    const snapshot = join(dir, explainer ? "explainer.html" : "artifact.md");
    writeFileSync(snapshot, body);
    if (explainer) {
      checkSameValues(body, base, head);
      const { fixes, figure, gone } = checkHtml(snapshot, base, head);
      checkLost(gone, base, head);
      checkDigest(pr, figure);
      const checked = readFileSync(snapshot, "utf8");
      if (checked !== body) checkUrls(checked);
      checkFixes(pr, fixes);
      writeFileSync(snapshot, `${checked}\n<!-- explainer-check: ok ${head} -->\n`);
    }

    const current = pullRef(endpoint);
    if (current.head !== head || current.base !== base) {
      throw new Error("検査中に PR の base または head が更新されたため、載せませんでした。");
    }
    putArtifact(`${endpoint}/artifacts/${name}`, explainer ? "embedded_html" : "generic", snapshot, head);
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
