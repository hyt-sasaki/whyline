import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const verificationHeadings = new Set([
  "自動の検査のほかに確かめたこと",
  "外から見える振る舞いが変わるか、自動の検査のほかに確かめたこと",
  "外から見える振る舞い／自動の検査のほかに確かめたこと",
]);
const explainerPaths = /^(?:(?:src|acceptance|rules|fixtures|ledger|config|\.github\/workflows)\/|(?:mise\.toml|package\.json)$)/;

export type ArtifactName = "verification" | "explainer";

function verificationSection(body: string): string {
  let active = false;
  let fence: string | undefined;
  let level = 0;
  const lines: string[] = [];
  for (const line of body.replace(/<!--[^]*?-->/g, "").split(/\r?\n/)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined;
      if (active) lines.push(line);
      continue;
    }
    if (marker) fence = marker;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      if (active && heading[1].length <= level) break;
      if (verificationHeadings.has(heading[2])) {
        active = true;
        level = heading[1].length;
        continue;
      }
    }
    if (active) lines.push(line);
  }
  return lines.join("\n").trim();
}

export function neededArtifacts(paths: readonly string[], body: string): ArtifactName[] {
  const required: ArtifactName[] = [];
  if (!verificationSection(body).startsWith("なし")) required.push("verification");
  if (paths.some((path) => explainerPaths.test(path))) required.push("explainer");
  return required;
}

export function missingArtifacts(required: readonly ArtifactName[], head: string, artifacts: unknown): ArtifactName[] {
  if (!Array.isArray(artifacts)) throw new Error("Artifacts の応答が一覧ではありません。");
  return required.filter((name) => !artifacts.some((item: unknown) => {
    if (typeof item !== "object" || item === null) return false;
    const { name: found, type, commit_oid, body } = item as Record<string, unknown>;
    return found === name && commit_oid === head && typeof body === "string" &&
      (name === "verification" ? type === "generic" :
        type === "embedded_html" && body.includes(`<!-- explainer-check: ok ${head} -->`));
  }));
}

export function artifactsStatus(required: readonly ArtifactName[], head: string, artifacts: unknown): {
  state: "pending" | "success";
  description: string;
} {
  const missing = missingArtifacts(required, head, artifacts);
  return missing.length ? {
    state: "pending",
    description: `待ち：${missing.join("、")}。AGENTS.md「Issue と PR の Artifacts」を参照。`,
  } : {
    state: "success",
    description: required.length ? "必要な Artifacts がそろっています。" : "このPRに必要な Artifacts はありません。",
  };
}

if (import.meta.main) {
  try {
    const [body, ...extra] = process.argv.slice(2);
    if (!body || extra.length) throw new Error("使い方: mise run artifacts:needed -- <PR 本文のファイル>");
    const paths = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", "origin/main...HEAD"], {
      encoding: "utf8",
    }).split("\0");
    for (const name of neededArtifacts(paths, readFileSync(body, "utf8"))) console.log(name);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
