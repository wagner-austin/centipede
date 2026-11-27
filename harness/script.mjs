// Runs a list of steps against the test page and saves screenshots.
// usage: node script.mjs <url> <outdir> <steps.json>
// steps: [["stick", x, y] | ["release"] | ["hold", name, bool] | ["auto", bool] | ["step", frames]
//         | ["view", mode, az, el, dist] | ["lookAt", x, y, z, az, el, dist] | ["lookAtPart", part, az, el, dist]
//         | ["follow"] | ["shot", name] | ["probe"] | ["stats"] | ["stones"] | ["rocks"]]
import { readFileSync } from "node:fs";
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [url, out, stepsFile] = process.argv.slice(2);
const steps = JSON.parse(readFileSync(stepsFile, "utf8"));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
page.on("console", m => { if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`); });
await page.goto(url + "?test=1");
await page.waitForFunction(() => window.__sim !== undefined, null, { timeout: 60000 });
for (const [op, ...args] of steps) {
  if (op === "shot") {
    await page.evaluate(() => { window.__sim.render(); window.__sim.render(); });
    await page.screenshot({ path: `${out}/${args[0]}.png` });
  } else if (op === "release") {
    await page.evaluate(() => window.__sim.stick(null));
  } else {
    // any op that answers something is printed
    const res = await page.evaluate(([o, a]) => window.__sim[o](...a), [op, args]);
    if (res !== undefined) console.log(op, JSON.stringify(res));
  }
}
console.log("errors", JSON.stringify(errors));
await browser.close();
