/**
 * The real index.html put into the test page, and a game made on it, for tests that need the page's
 * controls. The page is index.html itself, read as text, so a test runs against the markup and CSS
 * the phone gets.
 */
import pageHtml from "../../index.html?raw";
import * as THREE from "three";
import { afterEach } from "vitest";
import { HapticService } from "../../src/services/HapticService.js";
import { buildHapticDeps } from "../../src/services/production-hooks.js";
import { Game } from "../../src/game.js";
import type { Leg } from "../../src/gait.js";
import { ORIGIN_START, type StartPose } from "../../src/start.js";
import { BrowserStore, STORE_KEY, type CollectionStore } from "../../src/store.js";

const games = new Set<Game>();

// a game whose page named a fault fails the test that made it, once its textures have settled
afterEach(async (): Promise<void> => {
  const made = [...games];
  games.clear();
  for (const game of made) game.dispose();
  const faults = (await Promise.all(made.map(g => g.world.barkLoaded))).filter(f => f !== null);
  if (faults.length > 0) throw new Error(`PAGE_FAULT: ${faults.join("; ")}`);
});

/** Replace this document's head styles and body with index.html's (its scripts left out). */
export function mountPage(doc: Document): void {
  const parsed = new DOMParser().parseFromString(pageHtml, "text/html");
  for (const s of parsed.querySelectorAll("script")) s.remove();
  for (const s of doc.head.querySelectorAll("style[data-page]")) s.remove();
  for (const s of parsed.head.querySelectorAll("style")) {
    const style = doc.importNode(s, true);
    style.dataset["page"] = "";
    doc.head.append(style);
  }
  doc.body.replaceChildren(...[...parsed.body.childNodes].map(n => doc.importNode(n, true)));
}

/**
 * A game on the actual page, using Chromium's local storage unless a store is supplied, started at
 * `start`, its static files from `assets` (the page's own unless given).
 */
export function makeGame(store?: CollectionStore, start: StartPose = ORIGIN_START, assets: string = import.meta.env.BASE_URL): Game {
  if (store === undefined) {
    localStorage.removeItem(STORE_KEY);
    store = new BrowserStore(localStorage);
  }
  mountPage(document);
  const game = new Game({ win: window, doc: document, store, haptics: new HapticService(buildHapticDeps(navigator)), preserveDrawingBuffer: true, start, assets });
  games.add(game);
  return game;
}

/**
 * The object of a game's scene named `name` (src/model.ts names the meshes tests read), checked to be
 * a `kind`: the Centipede keeps its meshes private, so a test reads them as the scene draws them.
 * `kind` is typed as a constructor given no geometry and no material, so a generic kind such as
 * THREE.InstancedMesh is read at its own defaults (BufferGeometry, Material | Material[]).
 *
 * Raises:
 *   Error: SCENE_OBJECT_MISSING when the scene holds no `kind` of that name.
 */
export function sceneObject<T extends THREE.Object3D>(g: Game, name: string, kind: abstract new (geometry: undefined, material: undefined, count: never) => T): T {
  const found = g.scene.getObjectByName(name);
  if (!(found instanceof kind)) throw new Error(`SCENE_OBJECT_MISSING: the scene holds no ${kind.name} named ${name}`);
  return found;
}

/** Dispose of a game whose fault its test expects, and leave it out of the check after the test. */
export function releaseGame(g: Game): void {
  games.delete(g);
  g.dispose();
}

/** The game's walking leg on segment i and side side (-1 left, 1 right). */
export function legAt(g: Game, i: number, side: number): Leg {
  const leg = g.bug.gait.legs.find(l => l.i === i && l.side === side);
  if (leg === undefined) throw new Error(`no leg ${i}/${side}`);
  return leg;
}
