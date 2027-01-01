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

function run(opa: string, args: string[], snapshot?: Snapshot) {
  const command = [...args, "-d", recommended];
  const result = snapshot
    ? runWithArchive(snapshot.base, "policy/*.rego", [opa, ...command, "--stdin-input", "-b"], JSON.stringify(snapshot.input))
    : spawnSync(opa, [...command, "-d", "policy"], { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new CannotEvaluate(result.stderr.trim() || `OPA: ${result.signal ?? result.status}`, "policy/ のうち、上に出たファイルを直してください。");
  return result.stdout.trim() ? JSON.parse(result.stdout) : undefined;
}

function reasons(opa: string, snapshot?: Snapshot): string[] {
  // JSON alone cannot distinguish a Rego set from an array.
  const result = run(opa, ["eval", "-f", "values", "--strict-builtin-errors", `type_name(${deny}); ${deny}`], snapshot);
  if (!Array.isArray(result) || result[0] !== "set" || !Array.isArray(result[1])
    || !result[1].every((value: unknown) => typeof value === "string" && value.trim())) {
    throw new CannotEvaluate("policy/ のルールが、拒否の理由を文字列の集合で返しません。", "policy/ の package policy に、拒否の理由を文字列の集合で返す deny を書いてください。");
  }
  return result[1];
}

export async function basePolicy(base: string) {
  const opa = await findOpa();
  return (input: Snapshot["input"]) => reasons(opa, { base, input });
}

export async function checkPolicy() {
  const opa = await findOpa();
  reasons(opa);
  // An unknown recommendation silently evaluates to undefined. OPA lists it as external data.
  const deps: { base?: { value: string }[][] } = run(opa, ["deps", "-f", "json", deny]);
  for (const path of deps.base ?? []) {
    if (path[0]?.value === "data" && path[1]?.value === "whyline") {
      throw new CannotEvaluate(`policy/ に書いた推奨のルール ${path.map((part) => part.value).join(".")} はキットにありません。`, "policy/ で、その名前を直すか、使っている行を消してください。");
    }
  }
}
