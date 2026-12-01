/** Ventral diagnostic patterns. Species/form choices and primary references: docs/plans/butterfly-patterns.md. */
import { malachitePatches, mottling, tigerBars, zebraBands } from "./wing-markings.js";
import { P, FORE_VEINS, HIND_VEINS, band, dots, eyespot, fill, rootDust, veins, type WingPattern } from "./wing-paint.js";

const MONARCH_DARK = "#211a13";

export const monarchLower: WingPattern = {
  paint(g, fore): void {
    fill(g, fore ? "#db8a42" : "#d7ad6d", fore ? "#e7a458" : "#e8c589");
    veins(g, fore ? [0.02, 0.42] : [0.02, 0.5], fore ? FORE_VEINS : HIND_VEINS, MONARCH_DARK, 3.2);
    if (fore) dots(g, [[0.69, 0.18], [0.79, 0.16], [0.87, 0.22]], 5, "#f6eee1");
  },
  margin: { color: MONARCH_DARK, width: 26, spots: "#f4efe2" },
};

export const whiteLower: WingPattern = {
  paint(g, fore): void {
    fill(g, fore ? "#f3eee0" : "#cbd09c", "#d8d6a8");
    if (fore) dots(g, [[0.62, 0.32], [0.52, 0.42]], 7, "#525148");
    rootDust(g, "100,109,79", 0.3, 100);
  },
  margin: null,
};

export const paintedLower: WingPattern = {
  paint(g, fore): void {
    fill(g, fore ? "#cb8358" : "#8b7965", "#bcaa8b");
    if (fore) {
      band(g, [[0.53, 0.15], [0.8, 0.22], [0.75, 0.38]], 25, "#433c35");
      dots(g, [[0.67, 0.17], [0.79, 0.18], [0.85, 0.25]], 5, "#f5eddb");
    } else {
      mottling(g, "#e0d8bc");
      for (const [u, v] of [[0.65, 0.63], [0.6, 0.75], [0.46, 0.84], [0.3, 0.85]] as const) {
        dots(g, [[u, v]], 9, "#eee0b7");
        dots(g, [[u, v]], 6, "#594b36");
        dots(g, [[u, v]], 3, "#839c9d");
      }
    }
  },
  margin: { color: "#d6c9b0", width: 7, spots: null },
};

export const admiralLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#352e29", "#655849");
    if (fore) {
      band(g, [[0.3, 0.42], [0.52, 0.26], [0.62, 0.14]], 16, "#c04e32");
      dots(g, [[0.72, 0.18], [0.84, 0.21], [0.81, 0.3]], 5, "#e4e0d0");
      band(g, [[0.55, 0.4], [0.72, 0.34], [0.84, 0.27]], 4, "#6f8eac");
    } else mottling(g, "#a39683");
  },
  margin: { color: "#453d33", width: 8, spots: null },
};

export const swallowtailLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#e1cd64", "#eee198");
    if (fore) tigerBars(g);
    else {
      band(g, [[0.15, 0.74], [0.45, 0.78], [0.66, 0.66]], 20, "#302b25");
      dots(g, [[0.22, 0.74], [0.34, 0.76], [0.46, 0.76], [0.58, 0.71]], 5, "#df8b40");
      dots(g, [[0.24, 0.68], [0.36, 0.7], [0.48, 0.7]], 3, "#6a91b2");
    }
    veins(g, fore ? [0.02, 0.42] : [0.02, 0.5], fore ? FORE_VEINS : HIND_VEINS, "#958353", 1);
  },
  margin: { color: "#332e24", width: 17, spots: "#ecda85" },
};

export const buckeyeLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#9b7b55", "#bea57b");
    if (fore) {
      band(g, [[0.6, 0.15], [0.72, 0.25], [0.78, 0.3]], 17, "#e4d8b8");
      eyespot(g, 0.78, 0.3, 13); eyespot(g, 0.76, 0.15, 6);
      for (const bar of [[[0.25, 0.22], [0.32, 0.3]], [[0.38, 0.2], [0.45, 0.28]]] as const) band(g, bar, 7, "#c47740");
    } else {
      mottling(g, "#8b7056");
      dots(g, [[0.36, 0.78], [0.58, 0.7]], 3, "#5c4939");
    }
  },
  margin: { color: "#8b7056", width: 7, spots: null },
};

export const zebraLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#514c40", "#645d4c");
    zebraBands(g, fore, "#e9dfac");
    dots(g, fore ? [[0.12, 0.37], [0.19, 0.35]] : [[0.1, 0.5], [0.14, 0.56], [0.14, 0.6]], 3, "#b7372e");
  },
  margin: null,
};

export const morphoLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#604536", "#8d6c4b");
    band(g, fore ? [[0.43, 0.23], [0.58, 0.3], [0.49, 0.44]] : [[0.22, 0.48], [0.3, 0.65], [0.22, 0.86]], 4, "#bda27c");
    const spots = fore ? [[0.75, 0.2, 12], [0.74, 0.32, 14], [0.6, 0.41, 10]] as const
      : [[0.56, 0.52, 11], [0.64, 0.64, 16], [0.52, 0.78, 16], [0.31, 0.84, 12]] as const;
    for (const [u, v, radius] of spots) {
      dots(g, [[u, v]], radius, "#d4b88a");
      dots(g, [[u, v]], radius * 0.75, "#38291f");
      dots(g, [[u, v]], radius * 0.24, "#eee5d4");
    }
  },
  margin: { color: "#bb9972", width: 7, spots: null },
};

export const sulphurLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#ccd36a", "#e0dc88");
    dots(g, fore ? [[0.7, 0.26], [0.67, 0.35], [0.57, 0.43]] : [[0.57, 0.6], [0.62, 0.71], [0.48, 0.82]], 2, "#ae795e");
    if (fore) dots(g, [[0.5, 0.3]], 5, "#655940");
    else {
      dots(g, [[0.36, 0.64]], 10, "#bd856e"); dots(g, [[0.36, 0.64]], 7, "#f3eed8");
      dots(g, [[0.43, 0.6]], 5, "#bd856e"); dots(g, [[0.43, 0.6]], 3, "#f3eed8");
    }
  },
  margin: { color: "#b58b72", width: 3, spots: null },
};

export const gulfLower: WingPattern = {
  paint(g, fore): void {
    fill(g, fore ? "#c77f48" : "#875d3a", "#b88752");
    const spots = fore ? [[0.32, 0.32], [0.48, 0.29], [0.64, 0.27], [0.8, 0.24], [0.76, 0.33]] as const
      : [[0.12, 0.5], [0.27, 0.5], [0.42, 0.51], [0.58, 0.53], [0.67, 0.57], [0.61, 0.65],
        [0.49, 0.68], [0.35, 0.68], [0.23, 0.64], [0.14, 0.58], [0.36, 0.58], [0.5, 0.59]] as const;
    for (const [u, v] of spots) {
      // Ventral silver marks are elongated patches, rather than the small round dorsal spots.
      g.fillStyle = "#513c2d";
      g.beginPath(); g.ellipse(...P(u, v), 8, 10, -0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#f3f2df";
      g.beginPath(); g.ellipse(...P(u, v), 6.5, 8.5, -0.3, 0, Math.PI * 2); g.fill();
    }
  },
  margin: { color: "#8b6c48", width: 5, spots: null },
};

export const cloakLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#322b24", "#51473c");
    mottling(g, "#877a65");
    if (fore) band(g, [[0.52, 0.2], [0.61, 0.32], [0.52, 0.45]], 3, "#ad9c81");
  },
  margin: { color: "#c8bca1", width: 22, spots: null },
};

export const malachiteLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#b87943", "#d4a063");
    malachitePatches(g, fore, "#b6d88c");
  },
  margin: { color: "#b28c55", width: 9, spots: null },
};

export const birdwingLower: WingPattern = {
  paint(g, fore): void {
    fill(g, "#27241f", "#3c352a");
    veins(g, fore ? [0.02, 0.42] : [0.02, 0.5], fore ? FORE_VEINS.slice(1, 4) : HIND_VEINS.slice(0, 4), "#4886a8", 2);
    if (!fore) {
      dots(g, [[0.29, 0.53], [0.39, 0.54]], 4, "#d5dfd8");
      band(g, [[0.14, 0.52], [0.32, 0.59], [0.47, 0.6]], 5, "#709c75");
    }
  },
  margin: null,
};
