import type { Browser, Page } from "playwright-core";

/** 保護を切るのは、root で、はっきり許したときだけ。 */
export function launchOptions(uid: number | undefined, env: NodeJS.ProcessEnv) {
  const root = uid === 0;
  if (root && env.EXPLAINER_ALLOW_UNSANDBOXED !== "1") {
    throw new Error("root ではブラウザーの保護が働かないので、root でないユーザーで動かし直してください。" +
      "隔離した環境で、信頼できる HTML を調べるときだけ、EXPLAINER_ALLOW_UNSANDBOXED=1 を付けると動きます");
  }
  return { chromiumSandbox: !root, timeout: 15_000 };
}

async function launch(): Promise<Browser> {
  const options = launchOptions(process.getuid?.(), process.env);
  const executablePath = process.env.EXPLAINER_CHROMIUM;
  const reasons: string[] = [];
  // 読み込みに時間がかかるので、ブラウザーを使わないコマンドでは読まない。
  const { chromium } = await import("playwright-core");
  // 場所の指定がなければ Google Chrome を使い、なければ Playwright で入れた Chromium を使う。
  for (const choice of executablePath ? [{ executablePath }] : [{ channel: "chrome" }, {}]) {
    try {
      return await chromium.launch({ ...options, ...choice });
    } catch (error) {
      reasons.push(error instanceof Error ? error.message.split("\n")[0] : String(error));
    }
  }
  throw new Error("Chrome か Chromium を起動できません。Google Chrome を入れるか、Chromium の実行ファイルの場所を " +
    `EXPLAINER_CHROMIUM に書いて、もう一度動かしてください（${reasons.join("、")}）`);
}

/** ページの JavaScript、通信、ダウンロードを止めたブラウザーで調べる。 */
export async function withCheckPage<T>(check: (page: Page) => Promise<T>): Promise<T> {
  const browser = await launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block", acceptDownloads: false });
    await context.route("**/*", route => route.abort());
    return await check(await context.newPage());
  } finally {
    await browser.close();
  }
}
