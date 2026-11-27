// Close-ups of named body parts after a few seconds of walking.
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 412, height: 600 }, deviceScaleFactor: 2 });
await page.goto(url + "?test=1");
await page.waitForFunction(() => window.__sim !== undefined);
await page.evaluate(() => window.__sim.step(300));
const views = [
  ["head-top", "head", 0.0001, 1.25, 1.1],
  ["head-front", "head", 0.5, 0.35, 0.9],
  ["head-under", "head", 0.9, 0.08, 0.8],
  ["tail-top", 20, Math.PI, 1.0, 1.4],
  ["tail-side", 20, Math.PI * 0.7, 0.3, 1.2],
];
for (const [name, part, az, el, dist] of views) {
  await page.evaluate(([p, a, e, d]) => window.__sim.lookAtPart(p, a, e, d), [part, az, el, dist]);
  await page.screenshot({ path: `${out}/${name}.png` });
}
await browser.close();
