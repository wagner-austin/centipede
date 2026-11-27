// Stacks frame0..frame5.png from a directory into one strip.png for side-by-side review.
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";

const dir = process.argv[2];
const imgs = [0, 1, 2, 3, 4, 5].map(k => `data:image/png;base64,${readFileSync(`${dir}/frame${k}.png`).toString("base64")}`);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 824, height: 1020 } });
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:1fr 1fr;gap:2px;background:#000">${
  imgs.map((s, k) => `<div style="position:relative"><img src="${s}" style="width:100%;display:block"><b style="position:absolute;left:6px;top:4px;color:#fff;font:14px sans-serif">${k}</b></div>`).join("")}</body>`);
await page.screenshot({ path: `${dir}/strip.png`, fullPage: true });
await browser.close();
