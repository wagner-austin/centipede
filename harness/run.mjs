// Loads the page in headless Chromium, steps the simulation, prints the stats and saves screenshots.
// usage: node run.mjs <url> <outdir> <seconds>
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, out, secondsArg] = process.argv.slice(2);
const seconds = Number(secondsArg);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
page.on("console", m => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
await page.goto(url + "?test=1" + (process.env.EXTRA ?? ""));
await page.waitForFunction(() => window.__sim !== undefined, null, { timeout: 30000 });

// each shot: a follow view [az, el, dist], a body part ["head" | segment, az, el, dist], or the butterfly
const shots = [
  { at: 4, name: "overview", view: [0.9, 0.55, 10] },
  { at: 9, name: "close", part: ["head", 0.9, 0.3, 1.7] },
  { at: 14, name: "side-low", view: [1.6, 0.12, 3.2] },
  { at: 20, name: "top", view: [0.3, 1.3, 6] },
  { at: 26, name: "legs", view: [1.2, 0.22, 1.9] },
  { at: 30, name: "butterfly", fly: [0.8, 0.35, 0.9] },
  { at: 33, name: "head", part: ["head", 0.6, 0.45, 1.6] },
  { at: 40, name: "rear", view: [2.6, 0.35, 3.0] },
];
let t = 0;
for (const s of shots) {
  const n = Math.round((s.at - t) * 60);
  await page.evaluate(n => window.__sim.step(n), n);
  t = s.at;
  await page.evaluate(s => {
    const sim = window.__sim;
    if (s.view) sim.view(...s.view);
    else if (s.part) sim.lookAtPart(...s.part);
    else sim.lookAtButterfly(...s.fly);
    sim.render(); sim.render();
  }, s);
  await page.screenshot({ path: `${out}/${s.name}.png` });
}
const chunk = 600;
while (t < seconds) {
  await page.evaluate(n => window.__sim.step(n), chunk);
  t += chunk / 60;
}
const stats = await page.evaluate(() => window.__sim.stats());
delete stats.worst;
const butterflies = await page.evaluate(() => window.__sim.flockStats());
const flock = await page.evaluate(() => window.__sim.flock());
const world = await page.evaluate(() => window.__sim.world());
console.log(JSON.stringify({ simulatedSeconds: t, stats, butterflies, flock, world, errors }));
await browser.close();
