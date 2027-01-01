import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readCue } from "../external/cue.ts";
import { parseScript } from "../external/script-ast.ts";
import { whylineUsage } from "../external/whyline-usage.ts";

const root = join(import.meta.dirname, "../..");

/** 名前ごとの、いまの形。前後で比べて、増減と変更を出す。 */
export type Entries = Map<string, string>;
export type EntryDiff = { added: string[]; removed: string[]; changed: { name: string; before: string; after: string }[] };

export function compareEntries(before: Entries, after: Entries): EntryDiff {
  const line = (entries: Entries) => ([name, text]: [string, string]) => entries.has(name) ? [] : [`${name}：\`${text}\``];
  return {
    added: [...after].flatMap(line(before)),
    removed: [...before].flatMap(line(after)),
    changed: [...before].flatMap(([name, text]) => {
      const now = after.get(name);
      return now === undefined || now === text ? [] : [{ name, before: text, after: now }];
    }),
  };
}

// 型の宣言を書き出すと、関数の中身だけの変更は消え、引数と戻り値の形だけが残る。
function declarations(dir: string): Entries {
  const entries: Entries = new Map();
  if (!existsSync(join(dir, "src"))) return entries;
  const out = join(dir, ".declarations");
  // 比べるコミットの設定は読まない。古いコミットにはないことも、設定の変更で形が変わることもある。
  const config = join(dir, "declarations.json");
  writeFileSync(config, JSON.stringify({ include: ["src"], compilerOptions: {
    target: "esnext", module: "nodenext", strict: true, allowImportingTsExtensions: true, resolveJsonModule: true, types: ["node"],
    noCheck: true, declaration: true, emitDeclarationOnly: true, removeComments: true, rootDir: "src", outDir: out,
  } }));
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", config], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  if (error || status !== 0) throw new Error(`src/ の型の宣言を書き出せません: ${error?.message ?? stdout + stderr}`);
  const files = readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".d.ts")).sort();
  for (const file of files) {
    const source = readFileSync(join(out, file), "utf8");
    const { body } = parseScript(file, source).program;
    // 同じ名前のまま別の型を import すると、宣言の文は変わらない。宣言が使う名前ごとに、import の相手を添える。
    const imports = body.flatMap(node => node.type !== "ImportDeclaration" ? [] : node.specifiers.map(specifier => ({
      local: specifier.local.name,
      from: node.source.value + (specifier.type === "ImportSpecifier" ? ` の ${source.slice(specifier.imported.start, specifier.imported.end)}` : ""),
    })));
    for (const node of body) {
      if (node.type === "ImportDeclaration") continue;
      const text = source.slice(node.start, node.end).replace(/\s+/g, " ");
      const name = /^(?:export )?(?:default )?(?:declare )?(?:async )?(?:abstract )?(?:function|const|let|class|interface|type|enum|namespace) ([\w$]+)/.exec(text)?.[1];
      if (!name && text === "export {};") continue;
      const key = `src/${file.replace(/\.d\.ts$/, ".ts")} の ${name ?? "再公開"}`;
      const words = new Set(text.match(/[\w$]+/g));
      const used = imports.filter(({ local }) => words.has(local)).map(({ local, from }) => `${local} は ${from}`);
      entries.set(key, [entries.get(key), text, used.length ? `（${used.join("、")}）` : ""].filter(Boolean).join(" "));
    }
  }
  return entries;
}

function commands(dir: string): Entries {
  const entries: Entries = new Map();
  if (existsSync(join(dir, "src/main.ts"))) {
    for (const command of whylineUsage(dir)) {
      const [name] = command.split(" [");
      entries.set(`コマンド ${name}`, command);
    }
  }
  const tasks = (file: string, label: string) => {
    if (!existsSync(join(dir, file))) return;
    const { tasks: found = {} } = readCue([file, "--out", "json"], { cwd: dir }) as { tasks?: Record<string, unknown> };
    for (const [name, task] of Object.entries(found)) {
      const { description: _, ...rest } = typeof task === "object" && task ? { description: "", ...task } : { description: "", run: task };
      entries.set(`${label} ${name}`, JSON.stringify(rest));
    }
  };
  tasks("mise.toml", "mise のタスク");
  tasks("src/template/mise.toml", "利用者に置く mise のタスク");
  const manifest = join(dir, "package.json");
  if (existsSync(manifest)) {
    const json = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
    for (const field of ["version", "engines", "bin", "exports", "files", "dependencies", "devDependencies"]) {
      const value = json[field];
      if (value === undefined) continue;
      if (typeof value !== "object" || value === null) entries.set(`package.json の ${field}`, JSON.stringify(value));
      else if (Array.isArray(value)) for (const item of value) entries.set(`package.json の ${field} の ${item}`, "あり");
      else for (const [name, item] of Object.entries(value)) entries.set(`package.json の ${field} の ${name}`, JSON.stringify(item));
    }
  }
  return entries;
}

export function interfaceOf(dir: string): Entries {
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  return new Map([...commands(dir), ...declarations(dir)]);
}
