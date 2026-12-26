import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const explainerPaths = /^(?:(?:src|dev|acceptance|rules|fixtures|ledger|config|\.github\/workflows)\/|(?:mise\.toml|package\.json)$)/;

export type ArtifactName = "explainer";

// dashboard からも npm の依存なしで読む。コード例の中の <!-- はコメントを始めない。
function* proseLines(body: string) {
  let fence = "";
  let htmlEnd = "";
  for (let line of body.split(/\r?\n/)) {
    if (htmlEnd) {
      const end = line.toLowerCase().indexOf(htmlEnd);
      if (end === -1) continue;
      line = line.slice(end + htmlEnd.length);
      htmlEnd = "";
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (/^(?: {4}| {0,3}\t)/.test(line)) continue;
    const code = /^ {0,3}<(pre|code)(?=[\s>]|$)/i.exec(line);
    if (code) {
      const end = `</${code[1].toLowerCase()}>`;
      if (!line.toLowerCase().includes(end)) htmlEnd = end;
      continue;
    }
    line = line.replace(/<!--.*?-->/g, "");
    const start = line.indexOf("<!--");
    if (start !== -1) {
      htmlEnd = "-->";
      line = line.slice(0, start);
    }
    yield line;
  }
}

function onlyUnchangedChecked(body: string): boolean {
  let level = 0;
  let unchanged = false;
  for (const line of proseLines(body)) {
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
    if (heading) {
      if (heading[1].length <= level) level = 0;
      if (heading[2]?.trim().replace(/[ \t]+#+$/, "") === "外から見える振る舞いが変わるか") level = heading[1].length;
      continue;
    }
    if (!level) continue;
    const choice = /^ {0,3}[-*+][ \t]+\[[xX]\][ \t]+(変わらない|変わる)(?=[\s（(。、：:]|$)/.exec(line)?.[1];
    if (choice === "変わる") return false;
    if (choice === "変わらない") unchanged = true;
  }
  return unchanged;
}

export function neededArtifacts(paths: readonly string[], body: string): ArtifactName[] {
  return paths.some((path) => explainerPaths.test(path)) || !onlyUnchangedChecked(body) ? ["explainer"] : [];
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
