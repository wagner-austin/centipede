// Walks the centipede into the nearest tuft ahead and photographs it pressed and unpressed.
// usage: node grass2.mjs <url> <outdir>
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
await page.goto(url + "?test=1");
await page.waitForFunction(() => window.__sim !== undefined, null, { timeout: 60000 });
await page.evaluate(() => window.__sim.step(30));
const tuft = await page.evaluate(() => window.__sim.tuftAhead());
console.log("tuft", JSON.stringify(tuft));
// put the head just short of the tuft, so the walk carries the body through it
const [tx, tz] = tuft;
await page.evaluate(([x, z]) => { const s = window.__sim; s.jump(x, z + 1.2); s.step(1); }, [tx, tz]);
await page.evaluate(() => { window.__sim.stick(0, -1); });
for (let k = 0; k < 4; k++) {
  await page.evaluate(() => window.__sim.step(25));
  const p = await page.evaluate(() => window.__sim.probe());
  for (const off of [false, true]) {
    await page.evaluate(([x, z, off]) => {
      const s = window.__sim;
      s.pressOff(off);
      s.lookAt(x, 0.2, z, 0.9, 0.55, 3.2);
    }, [tx, tz, off]);
    await page.screenshot({ path: `${out}/t${k}-${off ? "off" : "on"}.png` });
  }
  console.log("head", JSON.stringify(p));
}
console.log("errors", JSON.stringify(errors));
await browser.close();
