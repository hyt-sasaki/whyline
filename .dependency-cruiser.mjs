import { cruise, format } from "dependency-cruiser";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";
import shared from "./config/dependency-cruiser.cjs";

const { options } = await shared;
const ruleSet = {
  options,
  forbidden: [
    {
      name: "kernel-independence",
      severity: "error",
      comment: "この import を外し、共通の型や処理を src/kernel/ に移してください。",
      from: { path: "^src/kernel/" },
      to: { path: "^src/(tools/|main\\.ts$)" },
    },
    {
      name: "independent-tools",
      severity: "error",
      comment: "src/tools/ の別のツールへの import を外し、共通の処理を src/kernel/ に移してください。",
      from: { path: "^src/tools/" },
      to: { path: "^src/tools/" },
    },
    {
      name: "no-cycles",
      severity: "error",
      comment: "循環を作る import を外してください。共通部分を src/kernel/ の別のファイルに移し、必要な所から import してください。",
      from: { path: "^src/" },
      to: { path: "^src/", circular: true },
    },
  ],
};

export default ruleSet;

if (import.meta.main) {
  const tsConfig = extractTSConfig(options.tsConfig.fileName);
  const { output } = await cruise(["src"], { ruleSet, validate: true }, {}, { tsConfig });
  if (!output.modules.some(({ source }) => source.startsWith("src/"))) {
    throw new Error("解析したモジュールが 0 件です。src/ と解析の設定を確認してください。");
  }
  process.stdout.write((await format(output, { outputType: "err-long" })).output);
  // CLI の終了コードは違反数なので、256 件で 0 に戻る。
  process.exitCode = output.summary.error === 0 ? 0 : 1;
}
