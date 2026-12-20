import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";

const kit = join(import.meta.dirname, "..");

export function sandbox(use: (dir: string) => void, keep = false): void {
  const dir = mkdtempSync(join(tmpdir(), "whyline-sandbox-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  let retained = false;
  try {
    const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: kit, encoding: "utf8" });
    const tarball = join(dir, packed.trim());
    execFileSync("npm", ["install", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", tarball], {
      cwd: dir, stdio: "pipe",
    });
    unlinkSync(tarball);
    git("init", "-q", "-b", "main");
    execFileSync(join(dir, "node_modules", ".bin", "whyline"), ["init"], { cwd: dir, stdio: "pipe" });
    git("add", "--", "mise.toml", "mise.lock", "ledger");
    git("-c", "user.name=Whyline Sandbox", "-c", "user.email=sandbox@example.invalid",
      "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "whyline init");
    use(dir);
    retained = keep;
  } finally {
    if (!retained) rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--keep")) {
    console.error("Usage: mise run sandbox [--keep]");
    process.exitCode = CANNOT_EVALUATE;
  } else {
    const keep = args[0] === "--keep";
    sandbox((dir) => {
      if (keep) console.log(dir);
      else execFileSync(join(dir, "node_modules", ".bin", "whyline"), ["check"], { cwd: dir, stdio: "inherit" });
    }, keep);
  }
}
