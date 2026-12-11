/**
 * The whole game played through its real entry points (Game, its stick, buttons and camera) in a real
 * Chromium, checking what a walk must keep and what the player must see: the gait never puts a foot
 * in a rock or a leg in the ground, the stick drives away from the camera at the walking speed, DASH
 * runs, and a butterfly the head walks into is caught, shown and kept.
 */
import { describe, expect, test } from "vitest";
import { Flight } from "../../src/butterfly.js";
import { TEMPO } from "../../src/centipede.js";
import { COMPANIONS } from "../../src/flock.js";
import { IDLE_TO_AUTO, type Game } from "../../src/game.js";
import { SPECIES, type SpeciesId } from "../../src/species.js";
import { BASE_SPEED, DRIVEN_DASH, DRIVEN_WALK, Pace, climbing } from "../../src/steering.js";
import { BrowserStore, STORE_KEY } from "../../src/store.js";
import { angleDiff, held } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** The collection kept in the browser's real localStorage, emptied first. */
const freshStore = (): BrowserStore => { localStorage.removeItem(STORE_KEY); return new BrowserStore(localStorage); };
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };
/** Run for this many of the centipede's own seconds, TEMPO of which pass in each second of the wall clock. */
const live = (g: Game, own: number): void => { run(g, own / TEMPO); };

/** Put the first wild butterfly at rest `gap` ahead of the head and `side` to its right, and face the camera along the heading. */
function placeAhead(g: Game, gap: number, side: number): SpeciesId {
  const tr = g.bug.trail, h = tr.head, fx = Math.sin(tr.heading), fz = Math.cos(tr.heading);
  const b = held(g.flock.wild[0], 0, g.flock.wild.length);
  const x = h.x + fx * gap - fz * side, z = h.z + fz * gap + fx * side;
  b.home.set(x, 0, z);
  b.restSpot.set(x, g.world.ground.surface(x, z) + 0.02, z);
  b.pos.copy(b.restSpot);
  b.vel.set(0, 0, 0);
  b.state = Flight.Rest; b.timer = 30;
  g.cam.follow = true; g.cam.az = tr.heading + Math.PI;
  return b.species.id;
}

describe("the player driving", () => {
  test("stick up walks away from the camera at the driven walking speed", () => {
    const g = makeGame();
    g.cam.az = 2.8;
    const h0 = { ...g.bug.trail.head };
    g.stick.updatePosition(0, -1);
    live(g, 6);
    const h = g.bug.trail.head;
    // away from a camera at azimuth az is the direction -(sin az, cos az)
    const away = { x: -Math.sin(2.8), z: -Math.cos(2.8) }, moved = Math.hypot(h.x - h0.x, h.z - h0.z);
    expect(((h.x - h0.x) * away.x + (h.z - h0.z) * away.z) / moved).toBeGreaterThan(0.8);
    expect(g.bug.steer.auto).toBe(false);
    expect(g.bug.steer.v).toBeCloseTo(BASE_SPEED * DRIVEN_WALK, 2);
    expect(Math.abs(angleDiff(g.bug.trail.heading, 2.8 - Math.PI))).toBeLessThan(0.35);
  });

  test("DASH runs at the driven dash speed with clean leg contact", () => {
    const g = makeGame();
    g.stick.updatePosition(0, -1);
    g.press.dash = true;
    live(g, 3);
    expect(g.bug.steer.state).toBe(Pace.Dash);
    expect(g.bug.steer.v).toBeCloseTo(DRIVEN_DASH, 2);
    expect(g.bug.stats.legInSurface).toBe(0);
  });

  test("the keys drive like the stick at full push, and letting go hands it to the autopilot", () => {
    const g = makeGame();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    run(g, 1);
    expect(g.bug.steer.drive).not.toBeNull();
    expect(g.bug.steer.v).toBeGreaterThan(2);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    run(g, IDLE_TO_AUTO + 0.1);
    expect(g.bug.steer.drive).toBeNull();
    expect(g.bug.steer.auto).toBe(true);
  });

  test("a resize refits the view", () => {
    const g = makeGame();
    g.resize(800, 400);
    expect(g.camera.aspect).toBe(2);
    expect(g.renderer.domElement.width).toBe(800 * g.renderer.getPixelRatio());
  });

  test("diagnostic density resizes scene and bloom targets together through rotation", () => {
    const originalRatio = window.devicePixelRatio;
    const originalUrl = location.href;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 3 });
    history.replaceState(null, "", "?pixelRatio=1.25");
    try {
      const g = makeGame();
      g.resize(412, 860);
      expect([g.renderer.domElement.width, g.renderer.domElement.height]).toEqual([515, 1075]);
      expect([g.pipeline.composer.renderTarget1.width, g.pipeline.composer.renderTarget1.height]).toEqual([515, 1075]);
      expect(g.pipeline.bloom.renderTargetBright.width).toBe(258);
      expect(g.camera.aspect).toBeCloseTo(412 / 860);
      g.resize(860, 412);
      expect([g.renderer.domElement.width, g.renderer.domElement.height]).toEqual([1075, 515]);
      expect(g.pipeline.composer.renderTarget2.width).toBe(1075);
      history.replaceState(null, "", originalUrl);
      g.resize(1024, 800);
      expect([g.renderer.domElement.width, g.renderer.domElement.height]).toEqual([2048, 1600]);
      expect(g.pipeline.composer.renderTarget1.width).toBe(2048);
      expect(g.pipeline.composer.renderTarget1.samples).toBe(2);
    } finally {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: originalRatio });
      history.replaceState(null, "", originalUrl);
    }
  });
});

describe("catching butterflies", () => {
  test("walking into a resting butterfly catches it: it rides along, is counted, saved and announced", () => {
    const store = freshStore();
    const g = makeGame(store);
    run(g, 0.5);
    const id = placeAhead(g, 5, 0.3);
    g.stick.updatePosition(0, -1);
    live(g, 4);
    expect(g.flock.caught).toBe(1);
    expect(g.flock.companions.map(b => b.species.id)).toContain(id);
    expect(store.load()?.[id]).toBeGreaterThanOrEqual(1);
    const toasts = [...document.querySelectorAll("#toast")];
    const toast = held(toasts[0], 0, toasts.length);
    expect(toast.classList.contains("show")).toBe(true);
    expect(toast.textContent).toContain(SPECIES.find(sp => sp.id === id)?.name ?? "missing");
    // the hint goes once something happens
    const hints = [...document.querySelectorAll<HTMLElement>("#hint")];
    expect(held(hints[0], 0, hints.length).style.opacity).toBe("0");
  });

  test("past the companion limit the longest-riding one is let go and flies off", () => {
    // from a start whose walk ahead stays on open ground (test claim ad6fae9b): from the origin's it
    // meets a trunk and climbs it, out of reach of butterflies set at rest on the soil
    const g = makeGame(undefined, { x: -150, z: 0, heading: 0 });
    let climbed = 0;
    const onFloor = (seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) { g.tick(DT); if (climbing(g.bug.trail.head)) climbed++; } };
    onFloor(0.5);
    for (let k = 0; k < COMPANIONS + 1; k++) {
      placeAhead(g, 4, 0);
      g.stick.updatePosition(0, -1);
      onFloor(2 / TEMPO);
    }
    // the walk's premise: on the soil throughout
    expect(climbed).toBe(0);
    // every placed one is caught, and any others the walk came across on the way
    expect(g.flock.caught).toBeGreaterThanOrEqual(COMPANIONS + 1);
    expect(g.flock.companions.length).toBe(COMPANIONS);
    // the last catch let one go moments ago, too soon for it to be out of sight
    expect(g.flock.leaving.length).toBeGreaterThanOrEqual(1);
    for (const b of g.flock.leaving) expect(b.leaving).toBe(true);
    for (const b of g.flock.companions) expect(b.wild).toBe(false);
    // the collection carries over to a new game on the same store
    const kept = freshStore();
    kept.save(g.flock.counts);
    const again = makeGame(new BrowserStore(localStorage));
    expect(again.flock.counts).toEqual(g.flock.counts);
  });
});
