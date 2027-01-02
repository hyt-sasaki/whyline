import { readFileSync } from "node:fs";

// This module must load before any syntax or feature that requires a newer Node.js.
function checkVersion(): string | undefined {
  const source = import.meta.url.endsWith(".ts");
  let range: unknown;
  try {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as
      { type?: unknown; name?: unknown; engines?: { node?: unknown } } | null;
    // A standalone source tree can have just a module scope, with no package or engine declaration.
    if (source && pkg?.type === "module" && pkg.name === undefined && pkg.engines === undefined) return;
    range = pkg?.engines?.node;
  } catch (error) {
    if (source && (error as NodeJS.ErrnoException).code === "ENOENT") return;
    return "whyline の package.json を読み取れません。";
  }
  const minimum = typeof range === "string" && /^>=(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(range);
  if (!minimum) return "whyline の package.json の engines.node には >=x.y.z の形で下限を指定してください。";

  const current = process.versions.node;
  const [version, prerelease] = current.split("-");
  const parts = version.split(".").map(Number);
  const reason = `whyline には Node.js ${minimum[0]} が必要です。現在は ${current} です。`;
  for (const [i, required] of minimum.slice(1).map(Number).entries()) {
    if (parts[i] !== required) return parts[i] < required ? reason : undefined;
  }
  if (prerelease) return reason;
}

export const nodeVersionError = checkVersion();
