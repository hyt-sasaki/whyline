import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";

const output = { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 } as const;

export function disableLazyFetch() {
  process.env.GIT_NO_LAZY_FETCH = "1"; // A hook must stay offline even in a partial clone.
}

export const git = (...args: string[]) => execFileSync("git", args, {
  ...output, stdio: ["ignore", "pipe", "pipe"],
});
export const nulList = (value: string) => value.split("\0").filter(Boolean);

export function requireBase(refs = ["refs/remotes/origin/main", "refs/heads/main"]) {
  for (const ref of refs) {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], output);
    if (result.error) throw result.error;
    if (result.status === 0) return result.stdout.trim();
    if (result.status !== 1) throw new Error(result.stderr.trim() || "git rev-parse failed");
  }
  throw new Error(`git base not found: ${refs.join(", ")}`);
}

export function repositoryRoot() {
  const root = spawnSync("git", ["rev-parse", "--show-toplevel"], output);
  return root.status === 0 ? root.stdout.replace(/\n$/, "") : process.cwd();
}

export async function streamDiff(args: string[], read: (chunk: string) => void) {
  const patch = spawn("git", args, { stdio: ["ignore", "pipe", "inherit"] });
  patch.stdout.setEncoding("latin1").on("data", read);
  if ((await once(patch, "close"))[0] !== 0) throw new Error("実装の差分を取得できません。");
}
