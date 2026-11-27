// Joins images into one contact sheet. usage: node sheet.mjs <out.png> <cols> <img>...
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";

const [out, cols, ...imgs] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 300 * +cols, height: 300 } });
const html = `<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},300px);background:#000">${
  imgs.map(p => `<img src="data:image/png;base64,${readFileSync(resolve(p)).toString("base64")}" style="width:300px;height:300px">`).join("")}</body>`;
await page.setContent(html);
await page.waitForLoadState("load");
await page.screenshot({ path: out, fullPage: true });
await browser.close();
