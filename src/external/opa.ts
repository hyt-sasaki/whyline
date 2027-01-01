import { execFile, spawnSync } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { runWithArchive } from "./git.ts";
import type { shellInput } from "./shell.ts";

const recommended = join(import.meta.dirname, "../../rules/policy");
const deny = "data.policy.deny";
type Snapshot = { base: string; input: ReturnType<typeof shellInput> };

// Hooks may run without mise activation. Never install tools from a hook.
async function findOpa() {
  try {
    const { stdout } = await promisify(execFile)("/bin/sh", ["-c", "command -v opa || MISE_AUTO_INSTALL=false MISE_OFFLINE=true mise which opa"]);
    return stdout.trim();
  } catch {
    throw new Error("OPA が見つかりません。opa を実行できるようにしてください。");
  }
}

// Read both the base and the working folder as an OPA bundle, so check never accepts a file that guard ignores.
function run(opa: string, args: string[], snapshot?: Snapshot) {
  const command = [opa, ...args, "-d", recommended];
  const result = snapshot
    ? runWithArchive(snapshot.base, "policy", [...command, "--stdin-input", "-b"], JSON.stringify(snapshot.input))
    : spawnSync(command[0], [...command.slice(1), "-b", "policy"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `OPA: ${result.signal ?? result.status}`);
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

function reasons(opa: string, snapshot?: Snapshot): string[] {
  // JSON alone cannot distinguish a Rego set from an array.
  const result = run(opa, ["eval", "-f", "values", "--strict-builtin-errors", `type_name(${deny}); ${deny}`], snapshot);
  if (!Array.isArray(result) || result[0] !== "set" || !Array.isArray(result[1])
    || !result[1].every((value: unknown) => typeof value === "string" && value.trim())) {
    throw new Error("policy/ の package policy に、拒否の理由を文字列の集合で返す deny を書いてください。");
  }
  return result[1];
}

/** プロジェクトがルールを選んでいるか。OPA は、リンクを作業フォルダーではたどり、コミットしたものではたどらないので、評価の前に断る。 */
export function hasPolicy(entries: { path: string; type: string }[]) {
  const links = entries.filter(({ type }) => type !== "file").map(({ path }) => path);
  if (links.length) throw new Error(`${links.join("、")} は、リンクか別のリポジトリなので読めません。policy/ には、ファイルをそのまま置いてください。`);
  return entries.some(({ path }) => path.endsWith(".rego"));
}

export async function basePolicy(base: string) {
  const opa = await findOpa();
  return (input: Snapshot["input"]) => reasons(opa, { base, input });
}

/** files は policy/ の中のファイル。 */
export async function checkPolicy(files: string[]) {
  const opa = await findOpa();
  reasons(opa);
  // A bundle holds only data.json, data.yaml and data.yml, so the values of these files never reach a rule.
  const unread = files.filter((path) => /\.(?:json|ya?ml)$/.test(path) && !/(?:^|\/)data\.(?:json|ya?ml)$/.test(path));
  // An unknown recommendation or value silently evaluates to undefined. OPA lists both as external data.
  // A rule may depend on a missing value (not data.x), so complain only when a file here could have held it.
  const deps: { base?: { value: string }[][] } = run(opa, ["deps", "-f", "json", deny]);
  const names = (deps.base ?? []).map((path) => path.map(({ value }) => value))
    .filter(([root, name]) => root === "data" && (name === "whyline" || unread.length)).map(([, ...name]) => name);
  const missing = names.find((name) => {
    const value = "data" + name.map((part) => `[${JSON.stringify(part)}]`).join("");
    return run(opa, ["eval", "-f", "values", value]) === undefined;
  });
  if (missing) {
    const path = ["data", ...missing].join(".");
    throw new Error(missing[0] === "whyline" ? `policy/ に書いた推奨のルール ${path} はキットにありません。`
      : `policy/ のルールが使う ${path} が見つかりません。${unread.join("、")} は読まないので、値は data.json、data.yaml、data.yml のどれかに書いてください。`);
  }
}
