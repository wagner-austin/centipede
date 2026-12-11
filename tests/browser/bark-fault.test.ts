/**
 * A game whose bark cannot load (src/game.ts, src/world.ts's barkLoaded from src/tree-bark.ts): it
 * names every texture that failed on its page and keeps that fault shown, and a game whose bark loads
 * names none and lets its help text fade. The bark set itself is tests/browser/tree-bark.test.ts's.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { SOIL_TINT_GLSL } from "../../src/soil.js";
import { ORIGIN_START } from "../../src/start.js";
import { LOAD_MARGIN, UNLOAD_SLACK } from "../../src/tree-field.js";
import { SCANS } from "../../src/tree-layout.js";
import { makeGame, releaseGame } from "./page.js";

describe("a game whose bark cannot load", () => {
  test("names every texture that failed on its page, and keeps it there", async () => {
    const g = makeGame(undefined, ORIGIN_START, "/no-such-place/"), hint = document.querySelector("#hint");
    const fault = await g.world.barkLoaded;
    // none is there: the close-up bark's two maps and each scan's three, in sorted order
    const files = ["bark_brown_02_diff", "bark_brown_02_nor", ...SCANS.flatMap(s => ["arm", "diff", "nor"].map(m => `${s.id}_${m}`))].sort();
    expect(fault).toBe(`BARK_TEXTURE_FAILED: ${files.map(f => `/no-such-place/trees/1024/${f}.ktx2`).join(", ")}`);
    expect([g.fault, hint?.textContent, hint instanceof HTMLElement ? hint.style.opacity : ""]).toStrictEqual([fault, fault, "1"]);
    // hiding the help text, as a touch or the start's timer does, leaves the fault shown
    g.hideHint();
    expect(hint instanceof HTMLElement ? hint.style.opacity : "").toBe("1");
    releaseGame(g);
  });

  test("whose bark loads names no fault, and its help text fades", async () => {
    const g = makeGame(), hint = document.querySelector("#hint");
    expect(await g.world.barkLoaded).toBe(null);
    // camera aspect and far plane cover loaded trees
    expect(g.camera.aspect).toBeCloseTo(window.innerWidth / window.innerHeight, 9);
    expect(g.camera.far).toBe(LOAD_MARGIN + UNLOAD_SLACK);
    // soil shader injects soilShade and SOIL_TINT_GLSL at #include <color_vertex>
    const soil = g.scene.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material instanceof THREE.MeshStandardMaterial && c.material.vertexColors,
    );
    if (!soil || !(soil.material instanceof THREE.MeshStandardMaterial)) throw new Error("soil mesh missing");
    const prev = soil.material.onBeforeCompile;
    let vertex = "";
    soil.material.onBeforeCompile = (shader, r): void => {
      prev(shader, r);
      vertex = shader.vertexShader;
    };
    soil.material.needsUpdate = true;
    g.render(1 / 60);
    expect(vertex).toContain(`#include <color_vertex>\nvColor = vec3( soilShade( wxz ) ) * ${SOIL_TINT_GLSL};`);
    // replaced in place rather than prepended (kills "" search-string mutant)
    expect(vertex.indexOf("#include <color_vertex>")).toBe(vertex.lastIndexOf("#include <color_vertex>"));
    // touching the canvas fades the help text through OrbitCam's onTouch callback
    await userEvent.click(g.renderer.domElement);
    expect([g.fault, hint instanceof HTMLElement ? hint.style.opacity : ""]).toStrictEqual([null, "0"]);
  });
});
