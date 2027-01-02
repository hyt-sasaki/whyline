import { statSync } from "node:fs";
import { relative, sep } from "node:path";
import type { IConfiguration, IForbiddenRuleType } from "dependency-cruiser";

function rules(folder: string): IForbiddenRuleType[] {
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`${folder} が見つかりません。.dependency-cruiser.ts に指定したフォルダーを確認してください。`);
  }
  const path = relative(".", folder).split(sep).join("/");
  const root = `^${RegExp.escape(path)}/`;
  const entry = `${root}index\\.ts$`;
  return [
    {
      name: `${path}/public-entry`,
      severity: "error",
      comment: `必要なものを ${path}/index.ts で公開し、外からはそのファイルを import してください。`,
      from: { pathNot: root },
      to: { path: root, pathNot: entry },
    },
    {
      name: `${path}/domain-only`,
      severity: "error",
      comment: `${path}/domain/ の中だけを import してください。入出力は ${path}/adapters/ に移し、値を渡してください。`,
      from: { path: `${root}domain/` },
      to: { pathNot: `${root}domain/` },
    },
    {
      name: `${path}/app-dependencies`,
      severity: "error",
      comment: `${path}/app/ に必要な型を置き、adapters の実装は外から渡してください。自分の index.ts を経由せず、app や domain のファイルを直接 import してください。`,
      from: { path: `${root}app/` },
      to: { path: [`${root}adapters/`, entry] },
    },
    {
      name: `${path}/no-cycles`,
      severity: "error",
      comment: "循環を作る import を外してください。共通部分を別のファイルに移し、両方からそのファイルを import してください。",
      from: { path: root },
      to: { circular: true },
    },
  ];
}

// 型だけの import を含めて読む設定と、TypeScript を解析できるかの確認を共有する。
export default async function layers(folders: string[]): Promise<IConfiguration> {
  const forbidden = folders.flatMap(rules);
  const { default: { options } } = await import("../dependency-cruiser.mts").catch((cause: unknown) => {
    throw new Error("TypeScript を解析できません。製品で npm install -D --save-exact typescript@7.1.2 を実行してください。", { cause });
  });
  return { options, forbidden };
}
