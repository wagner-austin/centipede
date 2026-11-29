/**
 * The butterfly species: how each looks (its wing outline and how its wings are painted), how big it
 * is, and how common (its weight in the draw for a new wild butterfly).
 */
import {
  FORE_VEINS, HIND_VEINS, P, W, H, band, dots, eyespot, fill, polygon, rootDust, veins, type OUTLINES, type WingPattern,
} from "./wing-paint.js";

import { malachitePatches, tigerBars, zebraBands } from "./wing-markings.js";
import {
  monarchLower, whiteLower, paintedLower, admiralLower, swallowtailLower, buckeyeLower, zebraLower,
  morphoLower, sulphurLower, gulfLower, cloakLower, malachiteLower, birdwingLower,
} from "./wing-undersides.js";

/** Every species there is, by the id the collection is kept under. */
export enum SpeciesId {
  Monarch = "monarch", White = "white", Painted = "painted", Admiral = "admiral", Swallowtail = "swallowtail",
  Buckeye = "buckeye", Zebra = "zebra", Morpho = "morpho", Sulphur = "sulphur", Gulf = "gulf", Cloak = "cloak",
  Malachite = "malachite", Birdwing = "birdwing",
}

export interface Species extends WingPattern {
  readonly id: SpeciesId;
  readonly name: string;
  readonly outline: keyof typeof OUTLINES;
  /** Its size relative to a monarch. */
  readonly size: number;
  /** How common it is: its weight in the draw. */
  readonly weight: number;
  /** Iridescent: glossier and metallic. */
  readonly shiny: boolean;
  /** The ventral surface; the inherited pattern is dorsal. */
  readonly underside: WingPattern;
}

/** A dark wing tip: from (u0, 0) along the leading edge to the tip and down to v1, curving back through (cu, cv) to (eu, ev). */
function apex(g: CanvasRenderingContext2D, color: string, u0: number, v1: number, cu: number, cv: number, eu: number, ev: number): void {
  g.fillStyle = color;
  g.beginPath(); g.moveTo(...P(u0, 0)); g.lineTo(...P(1, 0)); g.lineTo(...P(1, v1)); g.quadraticCurveTo(...P(cu, cv), ...P(eu, ev));
  g.closePath(); g.fill();
}

export const SPECIES: readonly Species[] = [
  {
    id: SpeciesId.Monarch, name: "Monarch", outline: "round", size: 1, weight: 3, shiny: false,
    underside: monarchLower,
    paint(g, isFore): void {
      fill(g, "#c8561a", "#e8801f");
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS, "#140c06", 3.2);
      if (isFore) {
        apex(g, "#140c06", 0.55, 0.36, 0.8, 0.26, 0.62, 0.2);
        dots(g, [[0.72, 0.13], [0.79, 0.15], [0.86, 0.18]], 4.2, "#f6b04a");
        dots(g, [[0.66, 0.09], [0.74, 0.08], [0.82, 0.09], [0.89, 0.11]], 2.6, "#f4efe2");
      }
    },
    margin: { color: "#140c06", width: 26, spots: "#f4efe2" },
  },
  {
    id: SpeciesId.White, name: "Cabbage White", outline: "soft", size: 0.82, weight: 5, shiny: false,
    underside: whiteLower,
    paint(g, isFore): void {
      fill(g, "#f4f1e6", "#ebe6d4");
      if (isFore) {
        g.fillStyle = "rgba(60,60,64,0.9)";
        g.beginPath(); g.moveTo(...P(0.62, 0.05)); g.quadraticCurveTo(...P(0.95, 0.05), ...P(1, 0.3));
        g.quadraticCurveTo(...P(0.82, 0.2), ...P(0.62, 0.05)); g.fill();
        dots(g, [[0.62, 0.32]], 9, "#38383c");
        dots(g, [[0.52, 0.42]], 7, "#38383c");
      } else {
        dots(g, [[0.32, 0.48]], 7, "rgba(60,60,64,0.8)");
      }
      rootDust(g, "90,90,96", 0.6, 70);
    },
    margin: null,
  },
  {
    id: SpeciesId.Painted, name: "Painted Lady", outline: "round", size: 0.95, weight: 4, shiny: false,
    underside: paintedLower,
    paint(g, isFore): void {
      fill(g, "#d9733a", "#eda15e");
      if (isFore) {
        apex(g, "#1a1210", 0.5, 0.4, 0.75, 0.32, 0.5, 0.18);
        g.fillStyle = "#1a1210";
        polygon(g, [[0.18, 0.29], [0.28, 0.24], [0.37, 0.28], [0.29, 0.32]]);
        polygon(g, [[0.33, 0.35], [0.43, 0.3], [0.52, 0.36], [0.47, 0.4]]);
        polygon(g, [[0.54, 0.4], [0.62, 0.34], [0.71, 0.4], [0.64, 0.45]]);
        band(g, [[0.56, 0.19], [0.65, 0.23]], 7, "#f6efe4");
        dots(g, [[0.7, 0.1], [0.82, 0.14], [0.9, 0.22], [0.78, 0.22]], 5, "#f6efe4");
      } else {
        dots(g, [[0.64, 0.64], [0.6, 0.73], [0.49, 0.81], [0.36, 0.85], [0.23, 0.81]], 6, "#1a1210");
        band(g, [[0.2, 0.56], [0.45, 0.6], [0.65, 0.58]], 7, "rgba(26,18,16,0.7)");
      }
    },
    margin: { color: "#1a1210", width: 14, spots: null },
  },
  {
    id: SpeciesId.Admiral, name: "Red Admiral", outline: "round", size: 0.95, weight: 3, shiny: false,
    underside: admiralLower,
    paint(g, isFore): void {
      fill(g, "#1c1614", "#2a201c");
      if (isFore) {
        band(g, [[0.3, 0.42], [0.52, 0.26], [0.62, 0.14]], 18, "#e0441c");
        dots(g, [[0.78, 0.1], [0.86, 0.16], [0.92, 0.24], [0.72, 0.2]], 5, "#f4f0ea");
      } else {
        band(g, [[0.12, 0.88], [0.45, 0.94], [0.74, 0.78]], 16, "#e0441c");
        dots(g, [[0.32, 0.88], [0.5, 0.88], [0.64, 0.8]], 2.5, "#1c1614");
      }
    },
    margin: { color: "#120e0c", width: 8, spots: null },
  },
  {
    id: SpeciesId.Swallowtail, name: "Tiger Swallowtail", outline: "tailed", size: 1.25, weight: 2, shiny: false,
    underside: swallowtailLower,
    paint(g, isFore): void {
      fill(g, "#f2cf3a", "#f6dc5a");
      g.fillStyle = "#16120c";
      if (isFore) {
        tigerBars(g);
      } else {
        polygon(g, [[0.02, 0.42], [0.18, 0.42], [0.12, 0.62], [0.02, 0.6]]);
        band(g, [[0.15, 0.74], [0.45, 0.78], [0.66, 0.66]], 16, "#16120c");
        dots(g, [[0.3, 0.76], [0.42, 0.78], [0.54, 0.74]], 4, "#5a7ae0");
        dots(g, [[0.6, 0.74]], 5, "#e8862a");
      }
      veins(g, isFore ? [0.02, 0.4] : [0.02, 0.48], isFore ? FORE_VEINS : HIND_VEINS.slice(0, 4), "rgba(22,18,12,0.7)", 1.6);
    },
    margin: { color: "#16120c", width: 18, spots: "#f2cf3a" },
  },
  {
    id: SpeciesId.Buckeye, name: "Common Buckeye", outline: "round", size: 0.85, weight: 3, shiny: false,
    underside: buckeyeLower,
    paint(g, isFore): void {
      fill(g, "#6e4e32", "#84603e");
      if (isFore) {
        band(g, [[0.6, 0.15], [0.72, 0.25], [0.78, 0.3]], 17, "#ece2cc");
        eyespot(g, 0.78, 0.3, 14);
        eyespot(g, 0.76, 0.15, 7);
        band(g, [[0.25, 0.22], [0.32, 0.3]], 7, "#e07a2a");
        band(g, [[0.38, 0.2], [0.45, 0.28]], 7, "#e07a2a");
      } else {
        eyespot(g, 0.45, 0.72, 17);
        eyespot(g, 0.66, 0.66, 10);
        band(g, [[0.12, 0.88], [0.45, 0.92], [0.74, 0.78]], 8, "#d27a32");
      }
    },
    margin: { color: "#3a2a1c", width: 8, spots: null },
  },
  {
    id: SpeciesId.Zebra, name: "Zebra Longwing", outline: "long", size: 1.05, weight: 1.5, shiny: false,
    underside: zebraLower,
    paint(g, isFore): void {
      fill(g, "#141210", "#1c1a16");
      zebraBands(g, isFore, "#f0e070");
    },
    margin: null,
  },
  {
    id: SpeciesId.Morpho, name: "Blue Morpho", outline: "round", size: 1.35, weight: 0.8, shiny: true,
    underside: morphoLower,
    paint(g, isFore): void {
      const grad = g.createRadialGradient(...P(0.1, 0.45), 8, ...P(0.35, 0.5), 220);
      grad.addColorStop(0, "#1a5ae8"); grad.addColorStop(0.55, "#2ea0ff"); grad.addColorStop(1, "#1446c0");
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS, "rgba(10,30,90,0.5)", 1.5);
      if (isFore) {
        apex(g, "#0e0c14", 0.4, 0.42, 0.78, 0.22, 0.4, 0.12);
        dots(g, [[0.7, 0.1], [0.8, 0.14], [0.88, 0.22]], 3.5, "#e8eef8");
      }
    },
    margin: { color: "#0e0c14", width: 18, spots: null },
  },
  {
    id: SpeciesId.Sulphur, name: "Clouded Sulphur", outline: "soft", size: 0.85, weight: 4, shiny: false,
    underside: sulphurLower,
    paint(g, isFore): void {
      fill(g, "#f2dc4a", "#f6e878");
      if (isFore) dots(g, [[0.5, 0.3]], 7, "#2a2010");
      else { dots(g, [[0.4, 0.66]], 8, "#e8902a"); dots(g, [[0.4, 0.66]], 4, "#f8c860"); }
      rootDust(g, "120,140,60", 0.5, 60);
    },
    margin: { color: "#2a2010", width: 14, spots: null },
  },
  {
    id: SpeciesId.Gulf, name: "Gulf Fritillary", outline: "long", size: 1.0, weight: 3, shiny: false,
    underside: gulfLower,
    paint(g, isFore): void {
      fill(g, "#e85a14", "#f47a24");
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS.slice(0, 5), "rgba(40,16,6,0.7)", 1.6);
      if (isFore) {
        dots(g, [[0.36, 0.3], [0.5, 0.26]], 6, "#1a0e08");
        dots(g, [[0.42, 0.37], [0.46, 0.33]], 4, "#f4f0e8");
        dots(g, [[0.34, 0.3], [0.48, 0.25]], 2.2, "#f4f0e8");
      } else {
        dots(g, [[0.3, 0.66], [0.45, 0.68], [0.6, 0.64], [0.7, 0.58]], 5, "#1a0e08");
      }
    },
    margin: { color: "#1a0e08", width: 9, spots: null },
  },
  {
    id: SpeciesId.Cloak, name: "Mourning Cloak", outline: "round", size: 1.1, weight: 1.5, shiny: false,
    underside: cloakLower,
    paint(g, isFore): void {
      fill(g, "#4a1e1c", "#5e2a24");
      if (isFore) dots(g, [[0.84, 0.08], [0.94, 0.16]], 6, "#f2e4b4");
      // The blue row lies on the dark field inward of the yellow outer border.
      dots(g, isFore ? [[0.84, 0.18], [0.81, 0.27], [0.72, 0.36], [0.59, 0.4]]
        : [[0.64, 0.57], [0.66, 0.67], [0.59, 0.77], [0.47, 0.83], [0.33, 0.84], [0.19, 0.77]], 4, "#587ac7");
    },
    margin: { color: "#ecd894", width: 30, spots: null },
  },
  {
    id: SpeciesId.Malachite, name: "Malachite", outline: "round", size: 1.05, weight: 1.5, shiny: false,
    underside: malachiteLower,
    paint(g, isFore): void {
      fill(g, "#2a1c14", "#3a2618");
      malachitePatches(g, isFore, "#7ee0a0");
    },
    margin: { color: "#1c140e", width: 12, spots: null },
  },
  {
    id: SpeciesId.Birdwing, name: "Rajah Brooke's Birdwing", outline: "long", size: 1.5, weight: 0.6, shiny: true,
    underside: birdwingLower,
    paint(g, isFore): void {
      fill(g, "#0c0e0c", "#141614");
      g.fillStyle = "#28e070";
      if (isFore) {
        // Seven tooth-shaped green forewing areas; one broad green field on the hindwing.
        for (const [u, v] of [[0.22, 0.29], [0.33, 0.27], [0.44, 0.25], [0.55, 0.24],
          [0.66, 0.24], [0.77, 0.24], [0.88, 0.25]] as const) {
          polygon(g, [[u - 0.05, v + 0.08], [u, v - 0.05], [u + 0.05, v + 0.08]]);
        }
      } else {
        polygon(g, [[0.08, 0.5], [0.35, 0.47], [0.6, 0.53], [0.64, 0.62], [0.48, 0.68], [0.16, 0.63]]);
      }
    },
    margin: null,
  },
];

/** How a species' commonness reads in the collection. */
export enum Rarity { Common = "common", Uncommon = "uncommon", Rare = "rare" }

/** A species' rarity from its weight: 3 and up common, 1.5 and up uncommon, else rare. */
export const rarity = (sp: Species): Rarity => (sp.weight >= 3 ? Rarity.Common : sp.weight >= 1.5 ? Rarity.Uncommon : Rarity.Rare);
