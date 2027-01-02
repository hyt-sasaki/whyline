import { getAvailableTranspilers } from "dependency-cruiser";
import type { IConfiguration } from "dependency-cruiser";

// TypeScript を読めないと dependency-cruiser は 0 件のまま成功するので、解析に使える版かを先に確かめる。
const ts = getAvailableTranspilers().find(({ name }) => name === "typescript");
if (!ts?.available || !ts.currentVersion.startsWith("typescript@7.")) {
  throw new Error("TypeScript を解析できません。mise run setup で固定した版を入れ直してください。");
}

export default {
  options: {
    tsPreCompilationDeps: true,
    // 使っているパッケージの中の import までは調べない。
    doNotFollow: { path: "(^|/)node_modules/" },
    tsConfig: { fileName: "tsconfig.json" },
  },
} satisfies IConfiguration;
