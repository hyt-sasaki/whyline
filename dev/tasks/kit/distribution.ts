import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

const project = "src/tsconfig.build.json";

export function filesUnder(dir: string) {
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => join(entry.parentPath, entry.name).split(sep).join("/")).sort();
}

// #122 は package.json の配布指定と apm/ を、#402 は npm pack と apm/.apm/、apm/config/ に含まれるファイルを調べる。
export function distribution(packed?: { path: string }[]) {
  const npm = packed?.map(file => file.path) ?? (JSON.parse(readFileSync("package.json", "utf8")) as { files: string[] }).files;
  const apm = packed ? ["apm/.apm", "apm/config"].flatMap(filesUnder) : ["apm/"];
  const { compilerOptions: { rootDir, outDir } } = JSON.parse(readFileSync(project, "utf8")) as
    { compilerOptions: { rootDir: string; outDir: string } };
  const source = join(dirname(project), rootDir), built = join(dirname(project), outDir);
  const sources = new Set([...npm, ...apm].flatMap(file => {
    if (file === built) return [source + "/"];
    const inside = relative(built, file);
    const path = inside.startsWith("..") ? file : join(source, inside).replace(/\.js$/, ".ts");
    return [!packed && !path.endsWith("/") && statSync(path).isDirectory() ? path + "/" : path];
  }));
  return { npm, apm, sources };
}
