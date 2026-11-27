// One butterfly of every species resting in a row well out of the centipede's reach, photographed.
// usage: node lineup.mjs <url> <outdir>
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
await page.goto(url + "?test=1");
await page.waitForFunction(() => window.__sim !== undefined, null, { timeout: 60000 });
await page.evaluate(() => window.__sim.step(30));
const [x, z] = await page.evaluate(() => window.__sim.lineup(9));
await page.evaluate(() => window.__sim.step(40));
const h = await page.evaluate(() => window.__sim.probe().h);
for (const [name, daz, el, dist] of [["row-top", 0, 1.2, 4.2], ["row-front", Math.PI, 0.3, 3.4]]) {
  await page.evaluate(([x, z, az, el, dist]) => window.__sim.lookAt(x, 0.1, z, az, el, dist), [x, z, h + daz, el, dist]);
  await page.screenshot({ path: `${out}/${name}.png` });
}
await page.setViewportSize({ width: 300, height: 300 });
await page.waitForTimeout(300);           // let the page take the new size before the first picture
const n = await page.evaluate(() => window.__sim.flock().wild.length);
for (let k = 0; k < n; k++) {
  await page.evaluate(([k, az]) => window.__sim.lookAtButterfly(az, 1.0, 1.7, `w${k}`), [k, h + Math.PI]);
  await page.screenshot({ path: `${out}/sp${k}.png` });
}
console.log(JSON.stringify(await page.evaluate(() => window.__sim.flock())));
console.log("errors", JSON.stringify(errors));
await browser.close();
