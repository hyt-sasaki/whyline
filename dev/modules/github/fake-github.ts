// A stand-in for GitHub: a `gh` that keeps the labels and commit statuses of one PR in a file.
// Tests look at what is left on the PR, not at which API calls were made.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { repo } from "../../../.github/workflows/required-checks.ts";

// 模擬の gh をシェルで書くテスト用。引数を順番ではなく名前で読み、GET のパスを $path に入れる。
export const readGetPath = `api= host= method= path=
while [ $# -gt 0 ]; do
  case "$1" in
    api) api=1 ;;
    --hostname) shift; host=$1 ;;
    --method) shift; method=$1 ;;
    repos/*) path=$1 ;;
    *) exit 1 ;;
  esac
  shift
done
test "$api $host $method" = "1 github.com GET"`;

export type Status = { sha: string; context: string; state: string; description: string };
export type PullRequest = { number: number; head: string; labels: string[]; statuses: Status[] };

// Runs as `gh`. Only what `gh api` needs here; anything else fails, so a new call has to be added on purpose.
const GH = `#!/usr/bin/env node
const { readFileSync, writeFileSync } = require("node:fs");
const file = __dirname + "/pr.json";
const pr = JSON.parse(readFileSync(file, "utf8"));
const fail = (message) => { console.error("gh: " + message); process.exit(1); };
const [command, ...args] = process.argv.slice(2);
if (command !== "api") fail("only gh api is supported: " + command);
let method, path, body;
while (args.length) {
  const arg = args.shift();
  if (arg === "--method" || arg === "-X") method = args.shift();
  else if (arg === "--hostname") args.shift();
  else if (arg === "--input" && args.shift() === "-") body = JSON.parse(readFileSync(0, "utf8"));
  else if (!arg.startsWith("-") && path === undefined) path = arg;
  else fail("unsupported argument: " + arg);
}
method ??= body ? "POST" : "GET";
const at = (path ?? "").replace(/^\\//, "").split("?")[0];
const base = ${JSON.stringify(`repos/${repo}/`)};
if (!at.startsWith(base)) fail("Not Found (HTTP 404): " + path);
const route = method + " " + at.slice(base.length);
const issue = "issues/" + pr.number + "/labels";
const labels = () => pr.labels.map((name) => ({ name }));
let answer;
if (route === "GET pulls/" + pr.number) {
  const own = { id: 1, full_name: ${JSON.stringify(repo)} };
  answer = { number: pr.number, state: "open", head: { sha: pr.head, repo: own }, base: { ref: "main", repo: own }, labels: labels() };
} else if (route === "GET " + issue) answer = labels();
else if (route === "POST " + issue || route === "PUT " + issue) {
  pr.labels = [...new Set([...(method === "PUT" ? [] : pr.labels), ...body.labels])];
  answer = labels();
} else if (route.startsWith("DELETE " + issue + "/")) {
  const name = decodeURIComponent(route.slice(("DELETE " + issue + "/").length));
  if (!pr.labels.includes(name)) fail("Label does not exist (HTTP 404)");
  pr.labels = pr.labels.filter((label) => label !== name);
  answer = labels();
} else if (/^POST statuses\\/[0-9a-f]{40}$/.test(route)) {
  if (!["error", "failure", "pending", "success"].includes(body.state)) fail("Validation Failed (HTTP 422)");
  if ([...(body.description ?? "")].length > 140) fail("description is too long (maximum is 140 characters) (HTTP 422)");
  answer = { sha: route.slice(-40), context: body.context, state: body.state, description: body.description ?? "" };
  pr.statuses.push(answer);
} else fail("Not Found (HTTP 404): " + method + " " + path);
writeFileSync(file, JSON.stringify(pr));
console.log(JSON.stringify(answer));
`;

/** Put one open PR behind a `gh`. Add `bin` to the front of PATH; `read` gives the PR as it is now. */
export function fakeGitHub(t: TestContext, pr: PullRequest): { bin: string; read: () => PullRequest } {
  const bin = mkdtempSync(join(tmpdir(), "whyline-gh-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, "pr.json"), JSON.stringify(pr));
  writeFileSync(join(bin, "gh"), GH);
  chmodSync(join(bin, "gh"), 0o755);
  return { bin, read: () => JSON.parse(readFileSync(join(bin, "pr.json"), "utf8")) as PullRequest };
}
