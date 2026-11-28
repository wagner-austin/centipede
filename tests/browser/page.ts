/**
 * The real index.html put into the test page, and a game made on it, for tests that need the page's
 * controls. The page is index.html itself, read as text, so a test runs against the markup and CSS
 * the phone gets.
 */
import pageHtml from "../../index.html?raw";
import { afterEach } from "vitest";
import { HapticService } from "../../src/services/HapticService.js";
import { buildHapticDeps } from "../../src/services/production-hooks.js";
import { Game } from "../../src/game.js";
import type { Leg } from "../../src/gait.js";
import { BrowserStore, STORE_KEY, type CollectionStore } from "../../src/store.js";

const games = new Set<Game>();

afterEach((): void => {
  for (const game of games) game.dispose();
  games.clear();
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

/** A game on the actual page, using Chromium's local storage unless a store is supplied. */
export function makeGame(store?: CollectionStore): Game {
  if (store === undefined) {
    localStorage.removeItem(STORE_KEY);
    store = new BrowserStore(localStorage);
  }
  mountPage(document);
  const game = new Game({ win: window, doc: document, store, haptics: new HapticService(buildHapticDeps(navigator)), preserveDrawingBuffer: true });
  games.add(game);
  return game;
}

/** The game's walking leg on segment i and side side (-1 left, 1 right). */
export function legAt(g: Game, i: number, side: number): Leg {
  const leg = g.bug.gait.legs.find(l => l.i === i && l.side === side);
  if (leg === undefined) throw new Error(`no leg ${i}/${side}`);
  return leg;
}
