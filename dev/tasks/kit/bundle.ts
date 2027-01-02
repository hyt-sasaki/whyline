import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { archive, extractPackage } from "../../modules/external/tar.ts";
import { licenses } from "./licenses.ts";
import { copyForPack } from "./pack-copy.ts";

// npm を使わずに入れられる配布ファイルを作る（#633）。CLI、依存、6 つの環境のネイティブのファイルを 1 つにまとめる。
// 使い方：node dev/tasks/kit/bundle.ts <出力先のフォルダー>
const root = join(import.meta.dirname, "../../..");
const name = "whyline-kit";
const targets = [
  ["linux", "x64", "glibc"], ["linux", "x64", "musl"], ["linux", "arm64", "glibc"], ["linux", "arm64", "musl"],
  ["darwin", "x64"], ["darwin", "arm64"],
];
const quiet = ["--ignore-scripts", "--no-audit", "--no-fund", "--silent"];
const npm = (cwd: string, ...args: string[]) => execFileSync("npm", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

export function bundle(out: string): string {
  using temp = mkdtempDisposableSync(join(tmpdir(), "whyline-bundle-"));
  const kit = join(temp.path, name);
  const modules = join(kit, "node_modules");
  {
    using copy = copyForPack(root);
    const packed = npm(copy.path, "pack", "--silent", "--pack-destination", temp.path).trim().split("\n").at(-1)!;
    extractPackage(join(temp.path, packed), kit);
  }
  for (const [os, cpu, libc] of targets) {
    const dir = join(temp.path, [os, cpu, libc].join("-"));
    mkdirSync(dir);
    for (const file of ["package.json", "package-lock.json"]) cpSync(join(root, file), join(dir, file));
    // npm ci は、入れるファイルをすべて package-lock.json のハッシュと照合する。
    npm(dir, "ci", "--omit=dev", ...quiet, `--os=${os}`, `--cpu=${cpu}`, ...(libc ? [`--libc=${libc}`] : []));
    cpSync(join(dir, "node_modules"), modules, { recursive: true, verbatimSymlinks: true });
  }
  for (const file of [".bin", ".package-lock.json"]) rmSync(join(modules, file), { recursive: true, force: true });
  checkTargets(modules);
  writeFileSync(join(kit, "THIRD_PARTY_LICENSES.txt"), licenses(modules, join(import.meta.dirname, "licenses")));

  mkdirSync(join(kit, "bin"));
  const { bin } = JSON.parse(readFileSync(join(kit, "package.json"), "utf8")) as { bin: Record<string, string> };
  for (const [command, file] of Object.entries(bin)) {
    symlinkSync(join("..", file), join(kit, "bin", command));
    chmodSync(join(kit, file), 0o755);
  }
  mkdirSync(out, { recursive: true });
  const file = join(out, name + ".tar.gz");
  writeFileSync(file, gzipSync(archive(temp.path, name), { level: 9 }));
  return file;
}

// npm は、合うネイティブのファイルがなくても成功する。
function checkTargets(modules: string): void {
  for (const scope of ["@oxc-parser", "@oxc-resolver"]) {
    const found = readdirSync(join(modules, scope));
    const missing = targets.map(([os, cpu, libc]) => ["binding", os, cpu, ...(libc ? [libc === "glibc" ? "gnu" : libc] : [])].join("-"))
      .filter((binding) => !found.includes(binding));
    if (missing.length) throw new Error(`${scope} のネイティブのファイルが足りません：${missing.join("、")}`);
  }
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (!out) throw new Error("出力先のフォルダーを渡してください。");
  console.log(bundle(resolve(out)));
}
