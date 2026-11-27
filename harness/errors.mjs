// Loads the page and prints every console message and page error for a few seconds.
// usage: node errors.mjs <url> [waitMs]
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, wait] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
page.on("pageerror", e => console.log("PAGEERROR", String(e), e.stack));
page.on("console", m => console.log(m.type(), m.text()));
page.on("requestfailed", r => console.log("REQFAIL", r.url()));
const t0 = Date.now();
await page.goto(url);
await page.waitForTimeout(Number(wait ?? 8000));
console.log("sim?", await page.evaluate(() => typeof window.__sim), "ms", Date.now() - t0);
await browser.close();
