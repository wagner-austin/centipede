// Tiles <prefix>0.png .. <prefix>{n-1}.png from a directory into <prefix>grid.png, numbered.
// usage: node grid.mjs <dir> <prefix> <n> [cols] [cropTop] [cropHeight]
import { chromium } from "/home/corvis/PROJECTS/MCPs-opus-coordination-study-1125/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";

const [dir, prefix, nArg, colsArg, topArg, hArg] = process.argv.slice(2);
const n = Number(nArg), cols = Number(colsArg ?? 2), top = Number(topArg ?? 0), h = Number(hArg ?? 1720);
const imgs = Array.from({ length: n }, (_, k) => `data:image/png;base64,${readFileSync(`${dir}/${prefix}${k}.png`).toString("base64")}`);
const browser = await chromium.launch();
const width = 1200;
const page = await browser.newPage({ viewport: { width, height: 800 } });
const cellW = Math.floor(width / cols), cellH = Math.round(cellW * h / 824);
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},1fr);gap:2px;background:#000">${
  imgs.map((s, k) => `<div style="position:relative;height:${cellH}px;overflow:hidden"><img src="${s}" style="width:${cellW}px;display:block;margin-top:${-Math.round(top * cellW / 824)}px"><b style="position:absolute;left:6px;top:4px;color:#fff;font:16px sans-serif;text-shadow:0 0 3px #000">${k}</b></div>`).join("")}</body>`);
await page.screenshot({ path: `${dir}/${prefix}grid.png`, fullPage: true });
await browser.close();
