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
    // 保守性（CHAR-2dda）を守る。循環があれば共通部分を別のファイルに分け、例外は足さない。
    // dev/ のツールを別のパッケージに分け、パッケージ間で循環を作れなくなったら、この規則を外す。
    {
      name: "no-dev-cycles",
      severity: "error",
      comment: "循環を作る import を外し、共通部分を dev/ の別のファイルに分けてください。規則に例外を足さないでください。",
      from: { path: "^dev/" },
      to: { path: "^dev/", circular: true },
    },
  ],
};

export default ruleSet;

if (import.meta.main) {
  const tsConfig = extractTSConfig(options.tsConfig.fileName);
  const roots = ["src", "dev"];
  const { output } = await cruise(roots, { ruleSet, validate: true }, {}, { tsConfig });
  for (const root of roots) {
    // import 先として名前だけ載ったファイルは解析件数に含めない。
    if (!output.modules.some(({ source, followable }) => followable !== false && source.startsWith(`${root}/`))) {
      throw new Error(`解析したモジュールが 0 件です。${root}/ と解析の設定を確認してください。`);
    }
  }
  process.stdout.write((await format(output, { outputType: "err-long" })).output);
  // CLI の終了コードは違反数なので、256 件で 0 に戻る。
  process.exitCode = output.summary.error === 0 ? 0 : 1;
}
