import { execFile, spawnSync } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { CannotEvaluate } from "./cannot-evaluate.ts";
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
    throw new CannotEvaluate("OPA が見つかりません。", "opa を実行できるようにしてください。mise を使うなら、mise use --path mise.toml aqua:open-policy-agent/opa@1.23 を実行します。");
  }
}

// Read both the base and the working folder as an OPA bundle, so check never accepts a file that guard ignores.
function run(opa: string, args: string[], snapshot?: Snapshot): unknown {
  const command = [opa, ...args, "-d", recommended];
  const result = snapshot
    ? runWithArchive(snapshot.base, "policy", [...command, "--stdin-input", "-b"], JSON.stringify(snapshot.input))
    : spawnSync(command[0], [...command.slice(1), "-b", "policy"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new CannotEvaluate(result.stderr.trim() || `OPA: ${result.signal ?? result.status}`, "policy/ のうち、上に出たファイルを直してください。");
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

const areReasons = (values: unknown): values is string[] =>
  Array.isArray(values) && values.every((value: unknown) => typeof value === "string" && value.trim());

function reasons(opa: string, snapshot?: Snapshot): string[] {
  // JSON alone cannot distinguish a Rego set from an array.
  const result = run(opa, ["eval", "-f", "values", "--strict-builtin-errors", `type_name(${deny}); ${deny}`], snapshot);
  if (!Array.isArray(result) || result[0] !== "set" || !areReasons(result[1])) {
    throw new CannotEvaluate("policy/ のルールが、拒否の理由を文字列の集合で返しません。", "policy/ の package policy に、拒否の理由を文字列の集合で返す deny を書いてください。");
  }
  return result[1];
}

/** プロジェクトがルールを選んでいるか。OPA は、リンクを作業フォルダーではたどり、コミットしたものではたどらないので、評価の前に断る。 */
export function hasPolicy(entries: { path: string; type: string }[]) {
  const links = entries.filter(({ type }) => type !== "file").map(({ path }) => path);
  if (links.length) throw new CannotEvaluate(`${links.join("、")} は、リンクか別のリポジトリなので読めません。`, "policy/ に、ファイルをそのまま置いてください。");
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
  const deps = run(opa, ["deps", "-f", "json", deny]) as { base?: { value: string }[][] };
  const names = (deps.base ?? []).map((path) => path.map(({ value }) => value))
    .filter(([root, name]) => root === "data" && (name === "whyline" || unread.length)).map(([, ...name]) => name);
  const missing = names.find((name) => {
    const value = "data" + name.map((part) => `[${JSON.stringify(part)}]`).join("");
    return run(opa, ["eval", "-f", "values", value]) === undefined;
  });
  if (missing) {
    const path = ["data", ...missing].join(".");
    throw missing[0] === "whyline"
      ? new CannotEvaluate(`policy/ に書いた推奨のルール ${path} はキットにありません。`, "policy/ で、その名前を直すか、使っている行を消してください。")
      : new CannotEvaluate(`policy/ のルールが使う ${path} が見つかりません。${unread.join("、")} は読まないので、ルールから使えません。`,
        "値を、policy/ の data.json、data.yaml、data.yml のどれかに書いてください。");
  }
}
