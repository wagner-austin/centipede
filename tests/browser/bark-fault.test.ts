/**
 * A game whose bark cannot load (src/game.ts, src/world.ts's barkLoaded from src/tree-bark.ts): it
 * names every texture that failed on its page and keeps that fault shown, and a game whose bark loads
 * names none and lets its help text fade. The bark set itself is tests/browser/tree-bark.test.ts's.
 */
import { describe, expect, test } from "vitest";
import { ORIGIN_START } from "../../src/start.js";
import { SCANS } from "../../src/tree-layout.js";
import { makeGame, releaseGame } from "./page.js";

describe("a game whose bark cannot load", () => {
  test("names every texture that failed on its page, and keeps it there", async () => {
    const g = makeGame(undefined, ORIGIN_START, "/no-such-place/"), hint = document.querySelector("#hint");
    const fault = await g.world.barkLoaded;
    // none is there: the close-up bark's two maps and each scan's three, in sorted order
    const files = ["bark_brown_02_diff", "bark_brown_02_nor", ...SCANS.flatMap(s => ["arm", "diff", "nor"].map(m => `${s.id}_${m}`))];
    expect(fault).toBe(`BARK_TEXTURE_FAILED: ${files.map(f => `/no-such-place/trees/${f}.jpg`).join(", ")}`);
    expect([g.fault, hint?.textContent, hint instanceof HTMLElement ? hint.style.opacity : ""]).toStrictEqual([fault, fault, "1"]);
    // hiding the help text, as a touch or the start's timer does, leaves the fault shown
    g.hideHint();
    expect(hint instanceof HTMLElement ? hint.style.opacity : "").toBe("1");
    releaseGame(g);
  });

  test("whose bark loads names no fault, and its help text fades", async () => {
    const g = makeGame(), hint = document.querySelector("#hint");
    expect(await g.world.barkLoaded).toBe(null);
    g.hideHint();
    expect([g.fault, hint instanceof HTMLElement ? hint.style.opacity : ""]).toStrictEqual([null, "0"]);
  });
});
