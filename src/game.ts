/**
 * The game put together: the renderer, the world, the centipede, the butterflies, the camera and the
 * controls, with one tick of simulation and one render. main.ts runs it in a frame loop; tests make
 * one and step it.
 */
import * as THREE from "three";
import { OrbitCam, START } from "./camera.js";
import { Centipede } from "./centipede.js";
import { CollectionUI } from "./collection.js";
import { HeldKeys } from "./client/held-keys.js";
import { cameraWish, screenPush, wireKeys, refuseExternalAction } from "./input.js";
import { AnalogJoystick } from "./overlay/AnalogJoystick.js";
import { SkillButton } from "./overlay/SkillButton.js";
import { wireJoystickToElements, wireSkillButtonToElement } from "./overlay/dom-wiring.js";
import { wireFullscreenToggle } from "./boot/fullscreen.js";
import type { HapticService } from "./services/HapticService.js";
import { HapticPatternName } from "./services/HapticPatterns.js";
import { find } from "./dom.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "./feeler-motion.js";
import { Flock } from "./flock.js";
import { FootprintTrail } from "./footprints.js";
import { FramePipeline } from "./frame-pipeline.js";
import { MossGuide } from "./moss-guide.js";
import { renderRatio } from "./render-budget.js";
import { buildModel } from "./model.js";
import { BODY_BACK, ORIGIN_START, type StartPose } from "./start.js";
import { CLEARANCE, climbing } from "./steering.js";
import type { CollectionStore, SavedPose } from "./store.js";
import type { TelemetrySnapshot } from "./telemetry.js";
import { WORLD_HALF, WORLD_SIZE } from "./terrain.js";
import { LOAD_MARGIN, UNLOAD_SLACK } from "./tree-field.js";
import { newWallHit } from "./tree-shape.js";
import { buildWorld, worldTreeLayout, type World } from "./world.js";

/** Left alone this long (seconds), the centipede wanders on its own; any control hands it straight back. */
export const IDLE_TO_AUTO = 1.8;

/** What a game is made from: the page it draws on and the services it uses there. */
export interface GameDeps {
  readonly win: Window;
  readonly doc: Document;
  /** Where the butterfly collection is kept. */
  readonly store: CollectionStore;
  readonly haptics: HapticService;
  /** Keep each frame readable after it is drawn (for screenshots in tests). */
  readonly preserveDrawingBuffer: boolean;
  /** Where the centipede starts (ORIGIN_START, or a route's). */
  readonly start: StartPose;
  /** Where the page's static files are served from (Vite's BASE_URL): the bark's textures. */
  readonly assets: string;
}

/** The held action button. */
export interface Buttons { dash: boolean }

/** How far a coordinate must move to wrap round: a whole world the other way, or nothing. */
export function wrapOffset(c: number): number {
  if (c >= WORLD_HALF) return -WORLD_SIZE;
  return c < -WORLD_HALF ? WORLD_SIZE : 0;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly pipeline: FramePipeline;
  readonly world: World;
  readonly bug: Centipede;
  readonly flock: Flock;
  readonly footprints: FootprintTrail;
  readonly mossGuide: MossGuide;
  readonly collection: CollectionUI;
  readonly cam: OrbitCam;
  readonly held = new HeldKeys();
  readonly stick = new AnalogJoystick();
  readonly press: Buttons = { dash: false };
  private readonly hint: HTMLElement;
  /** Seconds since the last control. */
  idle = 0;
  /** How many times the world has wrapped round. */
  wraps = 0;
  /** Seconds of the wall clock simulated, what the grass sways to (the centipede keeps its own, quicker clock). */
  t = 0;
  /** Draw the grass as if nothing pressed it (for comparing pictures). */
  pressOff = false;
  private readonly win: Window;
  private readonly centreV = new THREE.Vector3();
  private readonly butterflyPoints: THREE.Vector3[] = [];
  private readonly wallHit = newWallHit();
  private lastSafePose: StartPose;
  private readonly events = new AbortController();
  private readonly inputDisposers: (() => void)[] = [];
  private disposed = false;
  private faultText: string | null = null;
  /** Optional listener invoked whenever showFault records a page-level fault. */
  onFault: ((message: string) => void) | null = null;
  /** Phase durations (ms) recorded during the latest tick() and render() calls. */
  readonly lastTimings = { bugMs: 0, chunkMs: 0, treeMs: 0, renderMs: 0 };

  /**
   * Build everything and add the canvas to the page.
   *
   * Args:
   *   deps (GameDeps): the page and services.
   *
   * Raises:
   *   Error: ELEMENT_MISSING or ELEMENT_WRONG_KIND when the page lacks one of its controls.
   */
  constructor(deps: GameDeps) {
    const { win, doc, start } = deps;
    const layout = worldTreeLayout();
    layout.assertStartClear(start, CLEARANCE);
    this.win = win;
    this.lastSafePose = start;
    this.hint = find(doc, "#hint", HTMLElement);
    const ratio = renderRatio(win.devicePixelRatio, win.location.search, win.innerWidth, win.innerHeight);
    // EffectComposer renders into offscreen targets, so backbuffer MSAA would waste mobile GPU memory/bandwidth.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: deps.preserveDrawingBuffer });
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(win.innerWidth, win.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    doc.body.prepend(this.renderer.domElement);

    // drawn as far as any tree is kept: the ground is lost to the scene's haze long before, and bark
    // to its own; a far plane farther back costs depth precision next to nothing, which the near sets
    this.camera = new THREE.PerspectiveCamera(42, win.innerWidth / win.innerHeight, 0.03, LOAD_MARGIN + UNLOAD_SLACK);
    this.pipeline = new FramePipeline(this.renderer, this.scene, this.camera);
    this.world = buildWorld(this.scene, this.renderer, CLEARANCE, start, deps.assets, layout);
    // a bark texture that failed to load is named on the page, and stays there
    void this.world.barkLoaded.then(fault => { if (fault !== null) this.showFault(fault); });
    // the ground and trees round the start, made before the centipede stands on it (its body lies
    // behind its head, its middle about 4 back)
    const midX = start.x - Math.sin(start.heading) * 4, midZ = start.z - Math.cos(start.heading) * 4;
    this.world.chunks.fill(midX, midZ);
    this.world.trees.fill(midX, midZ);
    this.bug = new Centipede(buildModel(this.scene), this.world.ground, this.world.rocks, start, new Feelers(FEELER_RATE, ANTENNA_REACH));
    this.footprints = new FootprintTrail(this.scene);
    this.mossGuide = new MossGuide(this.scene);
    this.bug.gait.onStep = (pos, normal, fwd): void => { this.footprints.stamp(pos, normal, fwd, this.t); };
    this.collection = new CollectionUI(find(doc, "#collection", HTMLElement), find(doc, "#toast", HTMLElement), deps.haptics);
    this.flock = new Flock(this.scene, this.bug, this.world, deps.store, (sp, n, isNew) => {
      this.hideHint();
      this.collection.caught(sp, n, isNew);
    });
    this.mossGuide.update(this.bug.headPose, this.flock.wild, this.world.ground, this.t);
    this.collection.show(this.flock.counts);
    this.cam = new OrbitCam(this.camera, this.renderer.domElement, () => this.hideHint(), this.world.ground);
    // behind the tail whichever way the centipede starts facing
    this.cam.az = START.az + start.heading;

    this.inputDisposers.push(wireKeys(win, this.held));
    const stickEl = find(doc, "#stick", HTMLElement);
    this.inputDisposers.push(wireJoystickToElements(stickEl, find(stickEl, ".stick", HTMLElement), stickEl.clientWidth / 2, this.stick));
    stickEl.addEventListener("pointerdown", (): void => { this.hideHint(); deps.haptics.vibratePattern(HapticPatternName.Pop); }, { signal: this.events.signal });
    const bindings: readonly { id: keyof Buttons; key: string; code: string }[] = [
      { id: "dash", key: "Shift", code: "ShiftLeft" },
    ];
    for (const binding of bindings) {
      const button = new SkillButton({ ...binding, haptic: HapticPatternName.Pop, heldModifiers: [],
        navigate: undefined, runCommand: undefined, mouseButton: undefined },
      (): void => { this.press[binding.id] = true; }, (): void => { this.press[binding.id] = false; },
      (name): void => { deps.haptics.vibratePattern(name); }, refuseExternalAction, refuseExternalAction, refuseExternalAction);
      this.inputDisposers.push(wireSkillButtonToElement(find(doc, `#${binding.id}`, HTMLButtonElement), button, (): void => { this.hideHint(); }));
    }
    wireFullscreenToggle(doc);
    win.addEventListener("resize", () => this.resize(win.innerWidth, win.innerHeight), { signal: this.events.signal });

    this.bug.steer.auto = false;
    this.bug.centre(this.cam.target);
  }

  /** What failed in this game's page (a bark texture's BARK_TEXTURE_FAILED), or null. */
  get fault(): string | null { return this.faultText; }

  /** Fade the help text out, unless it names a fault. */
  hideHint(): void { if (this.faultText === null) this.hint.style.opacity = "0"; }

  /** Name a fault in the help text, shown and kept, and as fault. */
  showFault(message: string): void {
    this.faultText = message;
    this.hint.textContent = message;
    this.hint.style.opacity = "1";
    if (this.onFault !== null) this.onFault(message);
  }

  /** Clear a displayed page fault and hide the fault banner (used when recovering via Home). */
  clearFault(): void {
    this.faultText = null;
    this.hint.textContent = "";
    this.hint.style.opacity = "0";
  }

  /** Release this game's input, window subscriptions and renderer when its page is replaced. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.events.abort();
    for (const dispose of this.inputDisposers.splice(0)) dispose();
    this.cam.dispose();
    this.footprints.dispose();
    this.mossGuide.dispose();
    this.pipeline.dispose();
    this.world.disposeBark();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** Latest safe ground pose paired with the live camera orbit view, for reload persistence. */
  savedPose(): SavedPose {
    return { ...this.lastSafePose, az: this.cam.az, el: this.cam.el, dist: this.cam.dist };
  }

  /** Read the current simulation state into a reproducible telemetry snapshot. */
  telemetrySnapshot(): TelemetrySnapshot {
    const h = this.bug.trail.head, st = this.bug.steer, d = st.drive, s = this.bug.stats;
    return {
      pose: {
        x: h.x, y: h.y, z: h.z, heading: this.bug.trail.heading,
        nx: h.nx, ny: h.ny, nz: h.nz, kind: h.kind, climbing: climbing(h),
      },
      camera: { az: this.cam.az, el: this.cam.el, dist: this.cam.dist },
      controls: {
        auto: st.auto, dash: st.dash,
        driveX: d === null ? 0 : d.x, driveY: d === null ? 0 : d.y, driveMag: d === null ? 0 : d.mag,
      },
      stats: {
        frames: s.frames, planted: this.bug.plantedCount(), missedFootholds: s.missedFootholds,
        forcedSteps: s.forcedSteps, legInSurface: s.legInSurface, bellyClip: s.bellyClip,
        stretchOver: s.stretchOver, contacts: st.contacts, selfContacts: st.selfContacts,
        wallContacts: st.wallContacts, wraps: this.wraps,
      },
    };
  }

  /** Reset the centipede and camera cleanly back to spawn (used by the "Home" recovery button). */
  resetToSpawn(target: StartPose = ORIGIN_START): void {
    this.world.ground.trees.assertStartClear(target, CLEARANCE);
    const midX = target.x - Math.sin(target.heading) * 4, midZ = target.z - Math.cos(target.heading) * 4;
    this.world.chunks.fill(midX, midZ);
    this.world.trees.fill(midX, midZ);
    this.bug.reset(target);
    this.footprints.clear();
    this.mossGuide.reset();
    this.mossGuide.update(this.bug.headPose, this.flock.wild, this.world.ground, this.t);
    this.lastSafePose = target;
    this.idle = 0;
    this.bug.centre(this.cam.target);
    this.cam.setView(START.az + target.heading, START.el, START.dist);
    this.bug.update(0);
  }

  /** Re-sync GPU resources after the browser restores a lost WebGL context. */
  onContextRestored(): void {
    this.world.resetEnvironment();
    this.renderer.shadowMap.needsUpdate = true;
    this.resize(this.win.innerWidth, this.win.innerHeight);
  }

  /** Fit the view to a new window size. */
  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline.resize(w, h, renderRatio(this.win.devicePixelRatio, this.win.location.search, w, h));
  }

  /** Read the stick, keys and buttons into the steering's wish, once per frame. */
  readControls(dt: number): void {
    const push = screenPush(this.stick, this.held);
    const dash = this.press.dash || this.held.held.has("shift");
    this.idle = push || dash || this.stick.active ? 0 : this.idle + dt;
    const steer = this.bug.steer;
    steer.auto = this.idle >= IDLE_TO_AUTO;
    steer.drive = cameraWish(push, this.cam);
    steer.dash = dash;
  }

  /** Carry the centipede, the butterflies, trails and the camera by (dx, dz). */
  carry(dx: number, dz: number): void {
    this.bug.shift(dx, dz);
    this.flock.shift(dx, dz);
    this.footprints.shift(dx, dz);
    this.mossGuide.shift(dx, dz);
    this.cam.target.x += dx; this.cam.target.z += dz;
    this.lastSafePose = { x: this.lastSafePose.x + dx, z: this.lastSafePose.z + dz, heading: this.lastSafePose.heading };
  }

  /**
   * The world wraps: when the head walks off one side it comes in at the other. Every chunk is the
   * twin of the one WORLD_SIZE away, so moving all of it back by WORLD_SIZE changes nothing on screen.
   */
  wrapRound(): void {
    const h = this.bug.trail.head;
    const dx = wrapOffset(h.x), dz = wrapOffset(h.z);
    if (dx === 0 && dz === 0) return;
    this.carry(dx, dz);
    this.world.chunks.shift(dx, dz);
    this.world.trees.shift(dx, dz);
    this.wraps++;
  }

  /** One step of simulation. */
  tick(dt: number): void {
    const perf = this.win.performance;
    this.t += dt;
    this.readControls(dt);
    const tBug0 = perf.now();
    this.butterflyPoints.length = 0;
    for (const b of this.flock.wild) this.butterflyPoints.push(b.pos);
    this.bug.sensing.setButterflies(this.butterflyPoints);
    this.bug.advance(dt);
    this.wrapRound();
    this.bug.draw();
    this.lastTimings.bugMs = perf.now() - tBug0;
    this.flock.update(dt);
    this.footprints.update(this.t);
    this.mossGuide.update(this.bug.headPose, this.flock.wild, this.world.ground, this.t);
    // keep the chunks and trees round the body's middle, and build one queued piece of each
    const c = this.bug.centre(this.centreV);
    const tChunk0 = perf.now();
    this.world.chunks.update(c.x, c.z);
    this.world.chunks.work();
    const tTree0 = perf.now();
    this.lastTimings.chunkMs = tTree0 - tChunk0;
    this.world.trees.update(c.x, c.z);
    this.world.trees.work();
    this.lastTimings.treeMs = perf.now() - tTree0;
    const head = this.bug.trail.head;
    if (this.world.ground.trees.wall(head.x, head.z, false, this.wallHit).dist >= BODY_BACK) {
      this.lastSafePose = { x: head.x, z: head.z, heading: this.bug.trail.heading };
    }
  }

  /** Draw a frame, the camera having eased for `dt` seconds. */
  render(dt: number): void {
    const tRender0 = this.win.performance.now();
    const cam = this.cam, target = cam.target;
    cam.update(dt, this.bug.centre(this.centreV));
    this.world.place(this.camera, target, this.t);
    const sky = this.world.sky;
    this.world.sun.position.copy(target).add(sky.keyOffset);
    this.world.sun.target.position.copy(target);
    this.bug.setGlow(sky.night, this.t);
    this.pipeline.setBloom(sky.bloomStrength);
    const grass = this.world.chunks.grass;
    grass.sway(this.t);
    grass.pressed(this.pressOff ? 0 : this.bug.pressers(grass.pressers));
    this.pipeline.render();
    this.lastTimings.renderMs = this.win.performance.now() - tRender0;
  }
}
