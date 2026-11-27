/**
 * Finding the page's elements and painting textures, in a real Chromium: each failure is named, and
 * the 2D context a texture paints with is refused by name where the browser gives none.
 */
import { describe, expect, test } from "vitest";
import { canvasTexture, context2d, paint, rgba } from "../../src/canvas.js";
import { find, make } from "../../src/dom.js";

describe("find", () => {
  const root = (): HTMLElement => {
    const div = document.createElement("div");
    div.innerHTML = '<button class="go">Go</button><span class="label">x</span>';
    return div;
  };

  test("gives the element of the kind asked for", () => {
    const r = root();
    expect(find(r, ".go", HTMLButtonElement).textContent).toBe("Go");
    expect(find(r, ".label", HTMLElement).tagName).toBe("SPAN");
  });

  test("names a selector that matches nothing", () => {
    expect(() => find(root(), "#stick", HTMLElement)).toThrow('ELEMENT_MISSING: nothing matches "#stick"');
  });

  test("names an element of another kind than asked for", () => {
    expect(() => find(root(), ".label", HTMLButtonElement)).toThrow('ELEMENT_WRONG_KIND: ".label" is a SPAN, not a HTMLButtonElement');
  });
});

describe("make", () => {
  test("makes an element of the tag with the class and text", () => {
    const li = make("li", "found", "Monarch");
    expect(li).toBeInstanceOf(HTMLLIElement);
    expect(li.className).toBe("found");
    expect(li.textContent).toBe("Monarch");
  });
});

describe("painting", () => {
  test("paint gives a canvas of the size with its 2D context", () => {
    const { canvas, g } = paint(30, 20);
    expect([canvas.width, canvas.height]).toStrictEqual([30, 20]);
    expect(g.canvas).toBe(canvas);
  });

  test("a canvas already drawing with WebGL has no 2D context, and that is refused by name", () => {
    const canvas = document.createElement("canvas");
    expect(canvas.getContext("webgl2")).not.toBeNull();
    expect(() => context2d(canvas)).toThrow("CANVAS_2D_UNAVAILABLE: the browser gave no 2D context for a texture");
  });

  test("a texture holds colours in sRGB or data as they are, filtered as asked", () => {
    const { canvas } = paint(4, 4);
    const colour = canvasTexture(canvas, true), data = canvasTexture(canvas, false, 1);
    expect(colour.colorSpace).toBe("srgb");
    expect(colour.anisotropy).toBe(4);
    expect(data.colorSpace).toBe("");
    expect(data.anisotropy).toBe(1);
    expect(colour.image).toBe(canvas);
  });

  test("rgba writes a CSS colour of a triple and an alpha", () => {
    expect(rgba("255,170,60", 0.5)).toBe("rgba(255,170,60,0.5)");
  });
});
