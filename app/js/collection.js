// The butterfly collection on screen: a chip in the corner counting the species found, which opens a
// panel listing every species (painted once found, a dark silhouette until then) with how many of
// each were caught, and a toast for each catch.
import { haptic } from "./controls.js";
import { SPECIES, wingThumb } from "./wings.js";

export class CollectionUI {
  constructor(root, toast) {
    this.root = root;
    this.toastEl = toast;
    this.chip = root.querySelector(".coll-chip");
    this.count = root.querySelector(".coll-count");
    this.panel = root.querySelector(".coll-panel");
    this.list = root.querySelector(".coll-list");
    this.thumbs = new Map(SPECIES.map(sp => [sp.id, wingThumb(sp, 40).toDataURL()]));
    this.counts = {};
    this.toastTimer = 0;
    const stop = e => e.stopPropagation();
    for (const ev of ["pointerdown", "touchstart", "mousedown", "wheel"]) root.addEventListener(ev, stop);
    this.chip.addEventListener("click", () => this.toggle());
    root.querySelector(".coll-close").addEventListener("click", () => this.toggle(false));
  }

  toggle(on = this.panel.hidden) {
    this.panel.hidden = !on;
    this.chip.classList.toggle("is-on", on);
  }

  show(counts) {
    this.counts = counts;
    const found = SPECIES.filter(sp => counts[sp.id] > 0).length;
    this.count.textContent = `${found}/${SPECIES.length}`;
    this.list.replaceChildren(...SPECIES.map(sp => {
      const n = counts[sp.id];
      const row = document.createElement("li");
      row.className = n > 0 ? "found" : "missing";
      const img = document.createElement("img");
      img.src = this.thumbs.get(sp.id);
      img.alt = "";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = n > 0 ? sp.name : "???";
      const rarity = document.createElement("span");
      rarity.className = "rarity";
      rarity.textContent = sp.weight >= 3 ? "common" : sp.weight >= 1.5 ? "uncommon" : "rare";
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = n > 0 ? `×${n}` : "";
      row.append(img, name, rarity, num);
      return row;
    }));
  }

  caught(sp, n, isNew) {
    this.show(this.counts);
    haptic(isNew ? "pop" : "loot");
    this.toastEl.replaceChildren();
    const img = document.createElement("img");
    img.src = this.thumbs.get(sp.id);
    img.alt = "";
    const text = document.createElement("span");
    text.innerHTML = isNew ? `<b>New!</b> ${sp.name}` : `${sp.name} <small>×${n}</small>`;
    this.toastEl.append(img, text);
    this.toastEl.classList.add("show");
    this.chip.classList.remove("pulse");
    void this.chip.offsetWidth;            // restart the pulse animation
    this.chip.classList.add("pulse");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove("show"), 2600);
  }
}
