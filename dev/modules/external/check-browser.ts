import { chromium, type Page } from "playwright-core";

// check:dev-tools はテストから CI を外すので、元の値を CHECK_IN_CI で受け取る（mise.toml）。手元では空。
const inCi = (env: NodeJS.ProcessEnv) => env.CHECK_IN_CI === "true";

export function browserOptions(uid: number | undefined, env: NodeJS.ProcessEnv) {
  const root = uid === 0;
  if (root && env.EXPLAINER_ALLOW_UNSANDBOXED !== "1") {
    throw new Error("root では、非 root で起動し直してください。隔離環境の信頼できる HTML に限り EXPLAINER_ALLOW_UNSANDBOXED=1 で明示的に実行できます。");
  }
  // CI の実行環境には Google Chrome が入っている。Playwright のブラウザーは入っていない。
  const channel = inCi(env) && !env.EXPLAINER_CHROMIUM ? "chrome" : undefined;
  return { executablePath: env.EXPLAINER_CHROMIUM, channel, chromiumSandbox: !root, timeout: 15_000 };
}

/** この環境でブラウザーを起動できない理由。起動できるなら undefined。CI では必ず動かし、起動できなければ検査を落とす。 */
export async function cannotOpenPage(uid: number | undefined, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  if (inCi(env)) return;
  try {
    const browser = await chromium.launch(browserOptions(uid, env));
    await browser.close();
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
}

// 画面の検査ではページの JavaScript、通信、ダウンロードを許可しない。
export async function withCheckPage(check: (page: Page) => Promise<void>): Promise<void> {
  const browser = await chromium.launch(browserOptions(process.getuid?.(), process.env));
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false });
    await context.route("**/*", route => route.abort());
    await check(await context.newPage());
  } finally {
    await browser.close();
  }
}
