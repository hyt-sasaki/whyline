import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync } from "oxc-parser";
import { ResolverFactory } from "oxc-resolver";
import { chromium } from "playwright-core";

const [file = "src/main.ts"] = process.argv.slice(2);
const path = resolve(file);
const { module, errors } = parseSync(path, readFileSync(path, "utf8"));
if (errors.length) throw new Error(errors[0].message);
const resolver = new ResolverFactory({ extensions: [".ts", ".js"], tsconfig: "auto" });
const imports = module.staticImports.map(({ moduleRequest: { value } }) => {
  const found = resolver.resolveFileSync(path, value);
  return { value, to: found.path ? found.path.slice(process.cwd().length + 1) : found.error };
});
const root = process.getuid?.() === 0;
const browser = await chromium.launch({
  executablePath: process.env.EXPLAINER_CHROMIUM, channel: process.env.EXPLAINER_CHROMIUM ? undefined : "chrome", chromiumSandbox: !root,
});
const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
await page.setContent('<p style="width:500px">はみ出す</p>');
const width = await page.evaluate(() => document.documentElement.scrollWidth);
console.log(JSON.stringify({ node: process.version, platform: `${process.platform}-${process.arch}`, browser: browser.version(), imports, width }));
await browser.close();
