import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";

export function filesUnder(dir: string) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => join(entry.parentPath, entry.name).split(sep).join("/")).sort();
}

// #122 は package.json の配布指定と apm/ を、#402 は npm pack と apm/.apm/ に含まれるファイルを調べる。
export function distribution(packed?: { path: string }[]) {
  const npm: string[] = packed?.map(file => file.path) ?? JSON.parse(readFileSync("package.json", "utf8")).files;
  const apm = packed ? filesUnder("apm/.apm") : ["apm/"];
  const sources = new Set([...npm, ...apm].flatMap(file => {
    if (file === "dist") return ["src/", "config/dependency-cruiser.mts", "config/layers/"];
    const path = file
      .replace(/^dist\/(config\/.+?)(?:\.d)?\.m[jt]s$/, "$1.mts")
      .replace(/^dist\/(.+)\.js$/, "src/$1.ts")
      .replace(/^dist\/(.+\.json)$/, "src/$1");
    return [!packed && !path.endsWith("/") && statSync(path).isDirectory() ? path + "/" : path];
  }));
  return { npm, apm, sources };
}
