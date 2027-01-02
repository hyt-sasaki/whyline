import { AGENTS, APM_LOCK, lockedVersion, managedSection } from "../external/apm.ts";
import { agentPromise, kitVersion } from "../external/kit-package.ts";
import type { Violation } from "./graph.ts";

/** APM で入れた whyline のスキルとフックか、AGENTS.md の約束が、CLI とそろっていなければ、その違反を返す。 */
export async function versionDrift(): Promise<Violation[]> {
  const installed = await lockedVersion("hyt-sasaki/whyline");
  if (!installed) return [];
  const cli = kitVersion();
  const drift: Violation[] = [];
  if (installed !== cli) drift.push({
    rule: "REQ-38cs", id: APM_LOCK,
    message: `whyline の CLI は ${cli}、APM で入れたスキルとフックは ${installed} です。バージョンが違うと、CLI にないコマンドを案内したり、フックが編集を止め損ねたりします。`,
    fix: "mise.toml の github:hyt-sasaki/whyline のバージョンと、apm.yml の hyt-sasaki/whyline/apm# の後のタグを、同じバージョンにそろえてください。"
      + "そのあと mise install と mise exec -- apm install を実行してください。",
  });
  const section = managedSection();
  if (section !== undefined && !section.includes(agentPromise())) drift.push({
    rule: "REQ-j0fd", id: AGENTS,
    message: `${AGENTS} の <!-- apm:start --> と <!-- apm:end --> の間に、whyline ${cli} が配る約束の文がありません。このままだと、AI エージェントは古い約束に従います。`,
    fix: "mise exec -- apm install、mise exec -- apm compile、mise exec -- apm install を、この順に実行してください。"
      + "apm compile を先に実行すると、成功と表示されても、約束は古いままです。",
  });
  return drift;
}
