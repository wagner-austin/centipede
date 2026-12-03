/**
 * The butterfly collection on the real page, driven with real clicks: the chip opens and closes the
 * panel, the close button closes it, touches on it never reach the camera, every species has a row
 * (named once found, a silhouette until then), and a catch is announced in a toast that goes again.
 */
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { SPECIES, type Species } from "../../src/species.js";
import { held } from "../../src/util.js";
import { wingThumb } from "../../src/wings.js";
import { makeGame } from "./page.js";

const q = (selector: string): HTMLElement => {
  const found = document.querySelectorAll<HTMLElement>(selector);
  return held(found[0], 0, found.length);
};
/** Species k of SPECIES. */
const species = (k: number): Species => held(SPECIES[k], k, SPECIES.length);
/** The wings the collection shows a species by: a pair 40 tall, as a data URL. */
const wings = (k: number): string => wingThumb(species(k), 40).toDataURL();

describe("the collection panel", () => {
  test("opens from the chip, closes from the chip or its close button", async () => {
    makeGame();
    const chip = q("#collection .coll-chip"), panel = q("#collection .coll-panel");
    expect(panel.hidden).toBe(true);
    await userEvent.click(chip);
    expect(panel.hidden).toBe(false);
    expect(chip.classList.contains("is-on")).toBe(true);
    await userEvent.click(q("#collection .coll-close"));
    expect(panel.hidden).toBe(true);
    expect(chip.classList.contains("is-on")).toBe(false);
    await userEvent.click(chip);
    await userEvent.click(chip);
    expect(panel.hidden).toBe(true);
  });

  test("keeps its touches, wheel and presses from the camera under it", ({ onTestFinished }) => {
    makeGame();
    const reached: string[] = [];
    const listeners = new AbortController();
    onTestFinished(() => listeners.abort());
    for (const ev of ["pointerdown", "touchstart", "mousedown", "wheel"]) document.addEventListener(ev, () => reached.push(ev), { signal: listeners.signal });
    const chip = q("#collection .coll-chip");
    chip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    chip.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    chip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    chip.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    expect(reached).toStrictEqual([]);
    q("#hint").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(reached).toStrictEqual(["pointerdown"]);
  });

  test("lists every species, naming and counting the ones found and hiding the rest", () => {
    const g = makeGame();
    const rows = [...document.querySelectorAll<HTMLElement>("#collection .coll-list li")];
    expect(rows.length).toBe(SPECIES.length);
    // the monarch has always been with it; nothing else is found yet
    expect(q("#collection .coll-count").textContent).toBe(`1/${SPECIES.length}`);
    const first = held(rows[0], 0, rows.length);
    expect(first.className).toBe("found");
    expect(first.querySelector(".name")?.textContent).toBe(species(0).name);
    expect(first.querySelector(".num")?.textContent).toBe(`×${g.flock.counts["monarch"]}`);
    for (const row of rows.slice(1)) {
      expect(row.className).toBe("missing");
      expect(row.querySelector(".name")?.textContent).toBe("???");
      expect(row.querySelector(".num")?.textContent).toBe("");
    }
    // each row, found or not, shows its own species' wings, and no two species' wings are alike
    expect(rows.map(row => row.querySelector("img")?.src)).toStrictEqual(SPECIES.map((_, k) => wings(k)));
    expect(new Set(SPECIES.map((_, k) => wings(k))).size).toBe(SPECIES.length);
  });

  test("announces a first catch as new and a repeat with its count, and the toast goes after a while", async () => {
    const g = makeGame();
    const toast = q("#toast"), sp = species(3);
    g.flock.counts[sp.id] = 1;
    g.collection.caught(sp, 1, true);
    expect(toast.classList.contains("show")).toBe(true);
    expect(toast.textContent).toBe(`New! ${sp.name}`);
    // the toast shows the caught species' wings
    expect(toast.querySelector("img")?.src).toBe(wings(3));
    expect(q("#collection .coll-chip").classList.contains("pulse")).toBe(true);
    expect(q("#collection .coll-count").textContent).toBe(`2/${SPECIES.length}`);
    g.flock.counts[sp.id] = 2;
    g.collection.caught(sp, 2, false);
    expect(toast.textContent).toBe(`${sp.name} ×2`);
    await new Promise(resolve => { window.setTimeout(resolve, 2800); });
    expect(toast.classList.contains("show")).toBe(false);
  });
});
