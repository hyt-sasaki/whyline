import { readFileSync } from "node:fs";
import { github, type Api } from "../github/api.ts";
import { isWorkflowRun, readWorkflowEvent } from "../github/ci.ts";
import { readPull, sha as fullSha } from "../github/responses.ts";
import { webUrl } from "../github/web.ts";
import { latest, runTarget, type Target } from "./merge-target.ts";

// 初めの 3 つは古い名前。whyline route が新しい名前だけを返すようになったら消す（#640）。
const titles = new Map([
  ["auto-merge", "読まずにマージ"],
  ["read-contract", "要求とテストの差分だけ読む"],
  ["read-all", "全部読む"],
  ["drift", "ずれだけ見る"],
  ["summary", "要点を読む"],
  ["diff", "差分を読む"],
]);
// 自動マージの候補にしてよい区分。
export const mergeableRoutes = ["auto-merge", "drift"];
const labels = [...titles.keys()].map((route) => `review:${route}`);

// 同じ head に対しても、異なる PR や行き先で付いたステータスは使えない。
function comparison({ head, number }: Target) {
  return `${webUrl}/compare/main...${head}#main-pr-${number}`;
}

export function autoRoute(api: Api, target: Target) {
  const status = latest(api, target.head, "review-route");
  if (!status) return "missing";
  const prefix = mergeableRoutes.map((route) => titles.get(route) + "：").find((name) => status.description?.startsWith(name));
  return status.state === "success" && status.creator.login === "github-actions[bot]" &&
    status.target_url === comparison(target) && prefix &&
    status.description?.slice(prefix.length).trim() ? "auto-merge" : "stop";
}

function readRoute(file: string) {
  try {
    const { route, reasons } = JSON.parse(readFileSync(file, "utf8"));
    const title = titles.get(route);
    if (!title || !Array.isArray(reasons) || typeof reasons[0] !== "string") return;
    // パスには改行も入る。補助文字を途中で切らないよう、コードポイントで数える。
    const reason = reasons[0].replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, " ").trim();
    if (reason) return { label: `review:${route}`, description: [...`${title}：${reason}`].slice(0, 140).join("") };
  } catch {
    // route が途中で止まってファイルを残さなかった場合も、古い区分を外す。
  }
}

type Label = { name: string };

export function publish(api: Api, number: string, sha: string, file: string, target?: Target): void {
  if (!/^[1-9]\d*$/.test(number) || !fullSha.test(sha) || !file) {
    throw new Error("使い方: node dev/merge/review-route.ts <PR 番号> <コミットの SHA> <route の出力ファイル>");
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
  const currentLabels = () => {
    const pr = readPull(api, number);
    if (pr.state === "open" && pr.head.sha === sha) return new Set(pr.labels.map(({ name }) => name));
  };
  let current = currentLabels();
  for (const label of labels) {
    if (!current) return;
    if (label === result?.label || !current.has(label)) continue;
    api("DELETE", `${path}/${encodeURIComponent(label)}`);
    current = currentLabels();
  }
  if (!current || !result || current.has(result.label)) return;
  const added = api("POST", path, { labels: [result.label] }) as Label[];
  if (!added.some(({ name }) => name === result.label)) {
    throw new Error(`${result.label} を追加できません。リポジトリのラベルと権限を確認してください。`);
  }
}

if (import.meta.main) {
  const [number, sha, file] = process.argv.slice(2);
  const target = isWorkflowRun(process.env) ? runTarget(readWorkflowEvent(process.env)) : undefined;
  publish(github, number, sha, file, target);
}
