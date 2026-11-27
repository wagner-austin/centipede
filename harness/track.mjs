// Steps the sim and prints the head position, contacts and state every 5 simulated seconds.
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, secondsArg] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
await page.goto(url + "?test=1");
await page.waitForFunction(() => window.__sim !== undefined);
const rocks = await page.evaluate(() => window.__sim.rocks());
console.log("rocks", JSON.stringify(rocks));
let last = 0;
for (let t = 5; t <= Number(secondsArg); t += 5) {
  const s = await page.evaluate(() => { window.__sim.step(300); return window.__sim.probe(); });
  console.log(t, JSON.stringify(s), "contacts+", s.contacts - last);
  last = s.contacts;
}
await browser.close();
