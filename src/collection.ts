/**
 * The butterfly collection on screen: a chip in the corner counting the species found, which opens a
 * panel listing every species (painted once found, a dark silhouette until then) with how many of
 * each were caught, and a toast for each catch.
 */
import type { HapticService } from "./services/HapticService.js";
import { HapticPatternName } from "./services/HapticPatterns.js";
import { find, make } from "./dom.js";
import { SPECIES, rarity, type Species, type SpeciesId } from "./species.js";
import { emptyCounts } from "./store.js";
import { at } from "./util.js";
import { wingThumb } from "./wings.js";

const TOAST_MS = 2600;

export class CollectionUI {
  private readonly toastEl: HTMLElement;
  private readonly chip: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private readonly haptics: HapticService;
  /** Each species' wings as an image, made once. */
  private readonly thumbs: readonly string[];
  private counts: Readonly<Record<SpeciesId, number>> = emptyCounts();
  private toastTimer = 0;

  /**
   * Args:
   *   root (HTMLElement): the #collection element, holding .coll-chip, .coll-count, .coll-panel, .coll-list and .coll-close.
   *   toast (HTMLElement): where catches are announced.
   *   haptics (HapticService): plays a catch's buzz.
   */
  constructor(root: HTMLElement, toast: HTMLElement, haptics: HapticService) {
    this.toastEl = toast;
    this.haptics = haptics;
    this.chip = find(root, ".coll-chip", HTMLButtonElement);
    this.count = find(root, ".coll-count", HTMLElement);
    this.panel = find(root, ".coll-panel", HTMLElement);
    this.list = find(root, ".coll-list", HTMLElement);
    this.thumbs = SPECIES.map(sp => wingThumb(sp, 40).toDataURL());
    // touches on the collection are its own, never the camera's
    for (const ev of ["pointerdown", "touchstart", "mousedown", "wheel"]) root.addEventListener(ev, e => e.stopPropagation());
    this.chip.addEventListener("click", () => this.toggle(this.panel.hidden));
    find(root, ".coll-close", HTMLButtonElement).addEventListener("click", () => this.toggle(false));
  }

  /** Whether the panel is open. */
  get open(): boolean { return !this.panel.hidden; }

  /** Open or close the panel. */
  toggle(on: boolean): void {
    this.panel.hidden = !on;
    this.chip.classList.toggle("is-on", on);
  }

  private thumb(sp: Species): string { return at(this.thumbs, SPECIES.indexOf(sp)); }

  /** Show a collection: the found count on the chip and a row per species in the panel. */
  show(counts: Readonly<Record<SpeciesId, number>>): void {
    this.counts = counts;
    const caught = (sp: Species): number => counts[sp.id];
    this.count.textContent = `${SPECIES.filter(sp => caught(sp) > 0).length}/${SPECIES.length}`;
    this.list.replaceChildren(...SPECIES.map(sp => {
      const n = caught(sp);
      const row = make("li", n > 0 ? "found" : "missing", "");
      const img = make("img", "", "");
      img.src = this.thumb(sp);
      img.alt = "";
      row.append(img, make("span", "name", n > 0 ? sp.name : "???"), make("span", "rarity", rarity(sp)),
        make("span", "num", n > 0 ? `×${n}` : ""));
      return row;
    }));
  }

  /**
   * Announce a catch: refresh the list, buzz, show a toast and pulse the chip.
   *
   * Args:
   *   sp (Species): what was caught.
   *   n (number): how many of it have now been caught.
   *   isNew (boolean): whether it is the first.
   */
  caught(sp: Species, n: number, isNew: boolean): void {
    this.show(this.counts);
    this.haptics.vibratePattern(isNew ? HapticPatternName.Pop : HapticPatternName.Loot);
    const img = make("img", "", "");
    img.src = this.thumb(sp);
    img.alt = "";
    const text = make("span", "", "");
    if (isNew) text.append(make("b", "", "New!"), ` ${sp.name}`);
    else text.append(`${sp.name} `, make("small", "", `×${n}`));
    this.toastEl.replaceChildren(img, text);
    this.toastEl.classList.add("show");
    // restart the pulse animation: a reflow between removing and adding the class
    this.chip.classList.remove("pulse");
    void this.chip.offsetWidth;
    this.chip.classList.add("pulse");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("show"), TOAST_MS);
  }
}
