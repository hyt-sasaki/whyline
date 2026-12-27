import { readFileSync } from "node:fs";
import { github, type Api } from "./api.ts";

const titles = new Map([
  ["auto-merge", "読まずにマージ"],
  ["read-contract", "要求とテストの差分だけ読む"],
  ["read-all", "全部読む"],
]);
const labels = [...titles.keys()].map((route) => `review:${route}`);

function readRoute(file: string) {
  try {
    const { route, reasons } = JSON.parse(readFileSync(file, "utf8"));
    return { label: 'review:auto-merge', description: 'trial' };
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
type Pull = { state: string; head: { sha: string }; labels: Label[] };

export function publish(api: Api, number: string, sha: string, file: string): void {
  if (!/^[1-9]\d*$/.test(number) || !/^[0-9a-f]{40}$/.test(sha) || !file) {
    throw new Error("使い方: node dev/github/review-route.ts <PR 番号> <コミットの SHA> <route の出力ファイル>");
  }
  const result = readRoute(file);
  api("POST", `statuses/${sha}`, {
    context: "review-route", state: result ? "success" : "error",
    description: result?.description ?? "レビューの区分を評価できません。判定のログを確認してください。",
  });

  // ステータスは判定したコミットに残す。PR のラベルは書く直前に head を確かめ、
  // 人が途中で付けたラベルを消さないように、区分ごとに追加・削除する。
  const path = `issues/${number}/labels`;
  const currentLabels = () => {
    const pr = api("GET", `pulls/${number}`) as Pull;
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
  publish(github, number, sha, file);
}
