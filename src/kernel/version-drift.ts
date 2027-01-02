import { APM_LOCK, lockedVersion } from "../external/apm.ts";
import { kitVersion } from "../external/kit-package.ts";
import type { Violation } from "./graph.ts";

/** APM で入れた whyline のスキルとフックが、CLI と違うバージョンなら、その違反を返す。 */
export async function versionDrift(): Promise<Violation[]> {
  const installed = await lockedVersion("hyt-sasaki/whyline");
  if (!installed) return [];
  const cli = kitVersion();
  if (installed === cli) return [];
  return [{
    rule: "REQ-38cs", id: APM_LOCK,
    message: `whyline の CLI は ${cli}、APM で入れたスキルとフックは ${installed} です。バージョンが違うと、CLI にないコマンドを案内したり、フックが編集を止め損ねたりします。`,
    fix: "mise.toml の github:hyt-sasaki/whyline のバージョンと、apm.yml の hyt-sasaki/whyline/apm# の後のタグを、同じバージョンにそろえてください。"
      + "そのあと mise install と mise exec -- apm install を実行してください。",
  }];
}
