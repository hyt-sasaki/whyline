import { readFileSync } from "node:fs";
import { github, type Api } from "../../modules/github/api.ts";
import { isWorkflowRun, readWorkflowEvent } from "../../modules/github/ci.ts";
import { readPull, sha as fullSha, type PullDetail } from "../../modules/github/responses.ts";
import { webUrl } from "../../modules/github/web.ts";
import { alwaysManual, latest, runTarget, type Target } from "./merge-target.ts";

const titles = new Map([
  ["drift", "ずれだけ見る"],
  ["summary", "要点を読む"],
  ["diff", "差分を読む"],
]);
// 自動マージの候補にしてよい区分。
export const mergeableRoute = "drift";
const routeLabel = (route: string) => `review:${route}`;
// 管理者が、自分でマージする PR を一覧で見分けるための表示。自動マージの判定には使わない。
const manualLabel = "手動マージ";
const labels = [...[...titles.keys()].map(routeLabel), manualLabel];

// 同じ head に対しても、異なる PR や行き先で付いたステータスは使えない。
function comparison({ head, number }: Target) {
  return `${webUrl}/compare/main...${head}#main-pr-${number}`;
}

export function autoRoute(api: Api, target: Target) {
  const status = latest(api, target.head, "review-route");
  if (!status) return "missing";
  const prefix = `${titles.get(mergeableRoute)}：`;
  return status.state === "success" && status.creator.login === "github-actions[bot]" &&
    status.target_url === comparison(target) &&
    status.description?.startsWith(prefix) && status.description.slice(prefix.length).trim() ? "candidate" : "stop";
}

function readRoute(file: string) {
  try {
    const { route, reasons } = JSON.parse(readFileSync(file, "utf8")) as { route?: unknown; reasons?: unknown };
    if (typeof route !== "string") return;
    const title = titles.get(route);
    if (!title || !Array.isArray(reasons) || typeof reasons[0] !== "string") return;
    // パスには改行も入る。補助文字を途中で切らないよう、コードポイントで数える。
    const reason = reasons[0].replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, " ").trim();
    if (reason) return { label: routeLabel(route), description: [...`${title}：${reason}`].slice(0, 140).join("") };
  } catch {
    // route が途中で止まってファイルを残さなかった場合も、古い区分を外す。
  }
}

type Label = { name: string };

export function publish(api: Api, number: string, sha: string, file: string, target?: Target): void {
  if (!/^[1-9]\d*$/.test(number) || !fullSha.test(sha) || !file) {
    throw new Error("使い方: node dev/tasks/auto-merge/review-route.ts <PR 番号> <コミットの SHA> <route の出力ファイル>");
  }
  const result = readRoute(file);
  api("POST", `statuses/${sha}`, {
    context: "review-route", state: result ? "success" : "error",
    description: result?.description ?? "レビューの区分を評価できません。判定のログを確認してください。",
    target_url: target?.number === Number(number) && target.head === sha ? comparison(target) : undefined,
  });

  // ステータスは判定したコミットに残す。PR のラベルは書く直前に head を確かめ、
  // 人が途中で付けたラベルを消さないように、区分ごとに追加・削除する。
  const path = `issues/${number}/labels`;
  const current = () => {
    const pr = readPull(api, number);
    if (pr.state === "open" && pr.head.sha === sha) return pr;
  };
  const wanted = (pr: PullDetail) => {
    const automatic = result?.label === routeLabel(mergeableRoute) && !alwaysManual(pr);
    return [...(result ? [result.label] : []), ...(automatic ? [] : [manualLabel])];
  };
  const has = (on: Label[], label: string) => on.some(({ name }) => name === label);
  let pr = current();
  for (const label of labels) {
    if (!pr) return;
    if (wanted(pr).includes(label) || !has(pr.labels, label)) continue;
    api("DELETE", `${path}/${encodeURIComponent(label)}`);
    pr = current();
  }
  if (!pr) return;
  const attached = pr.labels;
  const missing = wanted(pr).filter((label) => !has(attached, label));
  if (!missing.length) return;
  const added = api("POST", path, { labels: missing }) as Label[];
  const failed = missing.filter((label) => !has(added, label));
  if (failed.length) throw new Error(`${failed.join("、")} を追加できません。リポジトリのラベルと権限を確認してください。`);
}

if (import.meta.main) {
  const [number, sha, file] = process.argv.slice(2);
  const target = isWorkflowRun(process.env) ? runTarget(readWorkflowEvent(process.env)) : undefined;
  publish(github, number, sha, file, target);
}
