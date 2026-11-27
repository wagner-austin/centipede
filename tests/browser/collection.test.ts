/**
 * The butterfly collection on the real page, driven with real clicks: the chip opens and closes the
 * panel, the close button closes it, touches on it never reach the camera, every species has a row
 * (named once found, a silhouette until then), and a catch is announced in a toast that goes again.
 */
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { SPECIES } from "../../src/species.js";
import { at } from "../../src/util.js";
import { makeGame } from "./page.js";

const q = (selector: string): HTMLElement => at([...document.querySelectorAll<HTMLElement>(selector)], 0);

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

  test("keeps its touches, wheel and presses from the camera under it", () => {
    makeGame();
    const reached: string[] = [];
    for (const ev of ["pointerdown", "touchstart", "mousedown", "wheel"]) document.addEventListener(ev, () => reached.push(ev));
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
    expect(at(rows, 0).className).toBe("found");
    expect(at(rows, 0).querySelector(".name")?.textContent).toBe(at(SPECIES, 0).name);
    expect(at(rows, 0).querySelector(".num")?.textContent).toBe(`×${g.flock.counts["monarch"]}`);
    for (const row of rows.slice(1)) {
      expect(row.className).toBe("missing");
      expect(row.querySelector(".name")?.textContent).toBe("???");
      expect(row.querySelector(".num")?.textContent).toBe("");
    }
  });

  test("announces a first catch as new and a repeat with its count, and the toast goes after a while", async () => {
    const g = makeGame();
    const toast = q("#toast"), sp = at(SPECIES, 3);
    g.flock.counts[sp.id] = 1;
    g.collection.caught(sp, 1, true);
    expect(toast.classList.contains("show")).toBe(true);
    expect(toast.textContent).toBe(`New! ${sp.name}`);
    expect(q("#collection .coll-chip").classList.contains("pulse")).toBe(true);
    expect(q("#collection .coll-count").textContent).toBe(`2/${SPECIES.length}`);
    g.flock.counts[sp.id] = 2;
    g.collection.caught(sp, 2, false);
    expect(toast.textContent).toBe(`${sp.name} ×2`);
    await new Promise(resolve => { window.setTimeout(resolve, 2800); });
    expect(toast.classList.contains("show")).toBe(false);
  });
});
