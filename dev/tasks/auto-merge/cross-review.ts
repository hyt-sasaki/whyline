import { github, list, repo, type Api } from "../../modules/github/api.ts";
import { readDiff, readPull, sha as fullSha, type ChangedFile, type Comment } from "../../modules/github/responses.ts";
import { aiEmail, reviewBot } from "../../modules/merge/public.ts";

type Commit = { sha: string; parents: { sha: string }[]; commit: { author: { email: string } | null } };
type Review = Comment & { state: string; commit_id: string | null };

/** 差分の中身を 1 つの文字列にする。main の変更でずれる行番号は含めない。全部を読めないときは undefined。 */
export function diffContent(files: ChangedFile[]): string | undefined {
  if (files.length >= 300) return;
  // 中身が返らないファイルは、ファイルの ID が同じときだけ同じとみなす。
  return JSON.stringify(files.map(({ filename, previous_filename, status, additions, deletions, patch, sha }) =>
    [filename, previous_filename, status, additions, deletions,
      patch === undefined ? { sha } : patch.replace(/^@@ -[\d,]+ \+[\d,]+ @@/gm, "@@")]));
}

// 差分の比べ方には、場所や実行の許可のような抜けがありうる。ふつうのコミットが 1 つでもあれば、比べずにレビューを受け直す。
function onlyMerged(commits: Commit[], reviewed: string): boolean {
  const seen = new Set([reviewed]);
  for (const { sha, parents } of commits.toReversed()) if (seen.has(sha)) for (const parent of parents) seen.add(parent.sha);
  return commits.every(({ sha, parents }) => seen.has(sha) || parents.length > 1);
}

// 見終えた記録は短い番号で書かれるので、PR のコミットから探す。やり直しが失敗すると状態は failed に上書きされるので、両方を読む。
function botCommits(body: string, commits: Commit[]): string[] {
  const [, short] = /^<!-- codex-review-receipt:v1 -->[^]*^\*\*Reviewed commit:\*\* `([0-9a-f]{7,40})`/m.exec(body) ?? [];
  const found = commits.filter(({ sha }) => short && sha.startsWith(short)).map(({ sha }) => sha);
  const [, state] = /^<!-- codex-review-state:v1 ([^\r\n]+) -->\r?$/m.exec(body) ?? [];
  if (!state) return found;
  try {
    const { code_review: { status, commit_sha: reviewed } } = JSON.parse(state) as { code_review: { status?: unknown; commit_sha?: unknown } };
    return status === "completed" && typeof reviewed === "string" && fullSha.test(reviewed) ? [...found, reviewed] : found;
  } catch {
    return found;
  }
}

/** PR の著者ごとに要るレビューが、いまのコミットか、main を取り込んだだけで差分が同じコミットを見ているか。足りないレビューと、頼み方を返す。 */
export function crossReview(api: Api, number: number): { head: string; missing: string[] } {
  const pr = readPull(api, number);
  const head = pr.head.sha;
  const commits = [...list<Commit>(api, `pulls/${number}/commits`)];
  if (commits.length !== pr.commits) {
    throw new Error("PR のコミット一覧を確定できません。件数が変わったか、API の取得上限に達しました。");
  }
  const emails = commits.filter(({ parents }) => parents.length < 2).map(({ commit }) => commit.author?.email);
  const reviews = [...list<Review>(api, `pulls/${number}/reviews`)]
    .filter(({ state }) => ["APPROVED", "COMMENTED", "CHANGES_REQUESTED"].includes(state));

  const read = (commit: string) => {
    try { return readDiff(api, pr.base.ref, commit); } catch { return; }
  };
  let current: ChangedFile[] | undefined;
  const same = (commit: string, now: ChangedFile[]) => {
    const files = onlyMerged(commits, commit) ? read(commit) : undefined;
    const content = files && diffContent(files);
    return content !== undefined && content === diffContent(now);
  };
  const missing: string[] = [];
  const need = (who: string, reviewed: string[], ask: string) => {
    if (reviewed.includes(head)) return;
    if (reviewed.length) current ??= read(head);
    const now = current;
    if (now && [...new Set(reviewed)].reverse().some((commit) => same(commit, now))) return;
    const last = commits.findLast(({ sha }) => reviewed.includes(sha))?.sha ?? reviewed.at(-1);
    missing.push(`${who}のレビューは${last ? ` ${last.slice(0, 7)} まで` : "なし"}。${ask}`);
  };
  if (emails.includes(aiEmail)) {
    const posts = [...reviews, ...list<Comment>(api, `issues/${number}/comments`)];
    need("実装の担当", posts.filter(({ user }) => user?.login === reviewBot).flatMap(({ body }) => botCommits(body ?? "", commits)),
      "PR に @codex review とコメントしてください。");
  }
  if (emails.some((email) => email !== aiEmail)) {
    need("検査の担当", reviews.filter(({ user, body }) => user?.login === repo.split("/")[0] && body?.startsWith("検査の担当のレビュー"))
      .flatMap(({ commit_id }) => commit_id ?? []), "「検査の担当のレビュー」で始まるレビューを依頼してください。");
  }
  return { head, missing };
}

/** cross-review.yml が main のコードで呼び、結果をコミットのステータスに書く。 */
export function publish(number: number, run: string, api: Api = github): string {
  const { head, missing } = crossReview(api, number);
  const latest = readPull(api, number);
  if (latest.state !== "open" || latest.head.sha !== head) return "PR が閉じたか、新しいコミットがあるので、結果を書きません。";
  const description = missing.join(" ") || "必要な相互レビューがそろっています。";
  api("POST", `statuses/${head}`, {
    context: "cross-review", state: missing.length ? "failure" : "success", description, target_url: run,
  });
  return description;
}
