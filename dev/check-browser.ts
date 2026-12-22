import { chromium, type Page } from "playwright-core";

export function browserOptions(uid: number | undefined, env: NodeJS.ProcessEnv) {
  const root = uid === 0;
  if (root && env.EXPLAINER_ALLOW_UNSANDBOXED !== "1") {
    throw new Error("root では、非 root で起動し直してください。隔離環境の信頼できる HTML に限り EXPLAINER_ALLOW_UNSANDBOXED=1 で明示的に実行できます。");
  }
  return { executablePath: env.EXPLAINER_CHROMIUM, chromiumSandbox: !root, timeout: 15_000 };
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
