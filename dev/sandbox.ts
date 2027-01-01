import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CANNOT_EVALUATE } from "../src/kernel/evaluability.ts";
import { gitOutput } from "./external/git.ts";
import { copyForPack } from "./kit/pack-copy.ts";

const kit = join(import.meta.dirname, "..");

let template: string | undefined;

/** A product repository with the packed kit installed. Built once per process, because packing and installing are slow. */
function initialized(): string {
  if (template) return template;
  const dir = mkdtempSync(join(tmpdir(), "whyline-sandbox-template-"));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) => gitOutput(args, { cwd: dir, stdio: "pipe" });
  using copy = copyForPack(kit);
  const packed = execFileSync("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: copy.path, encoding: "utf8" });
  const tarball = join(dir, packed.trim());
  execFileSync("npm", ["install", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", tarball], {
    cwd: dir, stdio: "pipe",
  });
  unlinkSync(tarball);
  // apm install は apm/ をそのまま apm_modules に置く。
  cpSync(join(kit, "apm"), join(dir, "apm_modules/hyt-sasaki/whyline/apm"), { recursive: true });
  git("init", "-q", "-b", "main");
  execFileSync(join(dir, "node_modules", ".bin", "whyline"), ["init"], { cwd: dir, stdio: "pipe" });
  git("add", "-A", "--", ".", ":!node_modules", ":!apm_modules");
  // コミットのあとに裏で動く git の掃除は、.git のファイルを作っては消す。すぐ後のコピーが読む途中で消えると落ちる。
  git("-c", "user.name=Whyline Sandbox", "-c", "user.email=sandbox@example.invalid", "-c", "maintenance.auto=false",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "whyline init");
  return template = dir;
}

export function sandbox(use: (dir: string) => void, keep = false): void {
  const source = initialized();
  // macOS の一時フォルダーはリンクなので、読み取りの許可と同じ実際のパスにそろえる。
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "whyline-sandbox-")));
  let retained = false;
  try {
    cpSync(source, dir, { recursive: true, verbatimSymlinks: true });
    // Git records file times, and the copies have new ones.
    gitOutput(["reset", "-q"], { cwd: dir, stdio: "pipe" });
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
