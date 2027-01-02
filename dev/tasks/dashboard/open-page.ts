import { withCheckPage } from "../../../apm/.apm/skills/whyline-explainer/scripts/public.ts";

// check:dev-tools はテストから CI を外すので、元の値を CHECK_IN_CI で受け取る（mise.toml）。手元では空。
/** この環境でブラウザーを起動できない理由。起動できるなら undefined。CI では必ず動かし、起動できなければ検査を落とす。 */
export async function cannotOpenPage(inCi = process.env.CHECK_IN_CI): Promise<string | undefined> {
  if (inCi === "true") return;
  try {
    await withCheckPage(async () => {});
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
}
