import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

// 同じ中身から同じファイルができるように、順番、所有者、時刻をそろえる。--sort は GNU tar にしかないので Linux で動かす。
export function archive(parent: string, name: string): Buffer {
  return execFileSync("tar", ["--sort=name", "--owner=0", "--group=0", "--numeric-owner", "--mtime=@0", "-cf", "-", name],
    { cwd: parent, maxBuffer: 256 * 1024 * 1024 });
}

// npm pack は、中身を package/ の下に入れる。
export function extractPackage(file: string, destination: string): void {
  mkdirSync(destination);
  execFileSync("tar", ["-xzf", file, "-C", destination, "--strip-components=1"]);
}
