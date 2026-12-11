/**
 * The forest floor: light and sky, a ground that is everywhere, the chunks of boulders, seedlings,
 * stones, grass, grit and leaf litter made around the centipede as it goes (chunks.ts), and the
 * world's great scanned trees (tree-layout.ts, tree-field.ts), stood round the game's own start
 * wherever this centipede starts. The world is WORLD_SIZE across and wraps round seamlessly
 * (terrain.ts).
 */
import * as THREE from "three";
import { boulderMaterials, boulderScans, placeBoulders, rockNormalData } from "./boulders.js";
import { canvasTexture, paint } from "./canvas.js";
import { CHUNK, ChunkField, warmChunkTemplates } from "./chunks.js";
import { Ground } from "./ground.js";
import { groundGeometry } from "./ground-mesh.js";
import type { Obstacle } from "./rocks.js";
import { shadowMapSize } from "./render-budget.js";
import { DUSK_SKY, NIGHT_SKY, newSkyState, sampleSky, type SkyState } from "./sky-cycle.js";
import { ORIGIN_START, type StartPose } from "./start.js";
import { SOIL_SHADE_GLSL, SOIL_TILE, SOIL_TINT_GLSL } from "./soil.js";
import { TERRAIN_GLSL } from "./terrain.js";
import { barkSet } from "./tree-bark.js";
import { TreeField } from "./tree-field.js";
import { TREE_SCAN_IDS, TreeLayout, placeTrees } from "./tree-layout.js";
import { seededRandom } from "./world/random.js";

export const WORLD_SEED = 0;           // the one world the game is played in: every chunk's layout is drawn from it
/**
 * Dusk-to-night forest sky palette shared by the visible sky dome and baked reflection environment.
 * Golden-violet dusk is the brightest phase (no harsh midday), transitioning into starlit night.
 */
export const SKY = {
  zenith: DUSK_SKY.zenith,
  horizon: DUSK_SKY.horizon,
  ground: DUSK_SKY.ground,
  sun: DUSK_SKY.sun,
  sunDirection: DUSK_SKY.sunDirection,
  moon: NIGHT_SKY.moon,
  moonDirection: NIGHT_SKY.moonDirection,
} as const;

// Every world reads the same fixed-seed pixels; renderer textures remain owned by each world.
let paintedSoil: HTMLCanvasElement | null = null;

/** The soil: one warm brown tile of damp and dry blotches, crumbs and rootlets, repeated seamlessly. */
function soilCanvas(): HTMLCanvasElement {
  if (paintedSoil !== null) return paintedSoil;
  const rng = seededRandom(20261126);
  const size = 1024, { canvas, g } = paint(size, size);
  g.fillStyle = "#6a5137";
  g.fillRect(0, 0, size, size);
  const wrapped = (draw: (dx: number, dy: number) => void): void => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(dx, dy);
  };
  const blob = (x: number, y: number, r: number, color: string): void => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    // drawn wrapped, so the tile repeats without seams
    wrapped((dx, dy) => {
      if (x + dx + r < 0 || x + dx - r > size || y + dy + r < 0 || y + dy - r > size) return;
      g.save(); g.translate(dx, dy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
    });
  };
  for (let i = 0; i < 260; i++) {
    const dark = rng() < 0.55;
    blob(rng() * size, rng() * size, 30 + rng() * 140,
      dark ? `rgba(38,26,16,${0.12 + rng() * 0.2})` : `rgba(150,120,86,${0.08 + rng() * 0.16})`);
  }
  for (let i = 0; i < 1600; i++) {
    const dark = rng() < 0.5;
    blob(rng() * size, rng() * size, 3 + rng() * 12,
      dark ? `rgba(30,20,12,${0.25 + rng() * 0.3})` : `rgba(170,140,104,${0.2 + rng() * 0.25})`);
  }
  for (let i = 0; i < 26000; i++) {
    const v = rng();
    g.fillStyle = v < 0.45 ? `rgba(28,18,10,${0.4 + rng() * 0.4})`
      : v < 0.93 ? `rgba(150,124,92,${0.3 + rng() * 0.35})` : `rgba(190,176,150,${0.3 + rng() * 0.3})`;
    const r = 0.6 + rng() * 1.6;
    g.fillRect(rng() * size, rng() * size, r, r);
  }
  // fine rootlets and fibres, drawn wrapped like the blobs
  g.lineCap = "round";
  for (let i = 0; i < 90; i++) {
    let x = rng() * size, y = rng() * size, a = rng() * Math.PI * 2;
    const pts: [number, number][] = [[x, y]];
    for (let k = 0; k < 8; k++) {
      a += (rng() - 0.5) * 0.9;
      x += Math.cos(a) * 9; y += Math.sin(a) * 9;
      pts.push([x, y]);
    }
    g.strokeStyle = `rgba(${rng() < 0.5 ? "40,28,18" : "150,124,90"},${0.35 + rng() * 0.3})`;
    g.lineWidth = 0.6 + rng() * 1.2;
    wrapped((dx, dy) => {
      g.beginPath();
      for (const [px, py] of pts) g.lineTo(px + dx, py + dy);
      g.stroke();
    });
  }
  paintedSoil = canvas;
  return canvas;
}


/** The world as the rest of the game sees it. */
export interface World {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** Current interpolated dusk-to-night sky and lighting state, refreshed on every place() call. */
  readonly sky: SkyState;
  /** Every obstacle in the chunks that exist, shared with steering, legs and butterflies. */
  readonly rocks: Obstacle[];
  readonly chunks: ChunkField;
  /** The trees as drawn, built round the centipede as it goes. */
  readonly trees: TreeField;
  /**
   * When bark downloads and transcoding finish: null or BARK_TEXTURE_FAILED naming every failed map.
   * place() uploads one map per frame; neutral bark remains until all of a material's maps are resident.
   */
  readonly barkLoaded: Promise<string | null>;
  /** Soil, stones and trees: what everything touches. */
  readonly ground: Ground;
  /** Prepare the reflection environment, ground, sky cycle, and pre-uploaded bark textures for a frame. */
  place(camera: THREE.Camera, focus: THREE.Vector3, t?: number): void;
  /** Drop the baked reflection environment so the next rendered frame re-bakes it after WebGL context restoration. */
  resetEnvironment(): void;
  disposeBark(): void;
}

/** Warm fixed main-thread procedural world assets while Web Workers build tree ScanModels. */
export function warmWorldAssets(): void {
  soilCanvas();
  warmChunkTemplates();
  boulderScans();
  rockNormalData();
}

/** Build the world's authoritative tree and climbable boulder layout for WORLD_SEED around ORIGIN_START. */
export function worldTreeLayout(): TreeLayout {
  const trees = placeTrees(WORLD_SEED, ORIGIN_START);
  return new TreeLayout([...trees, ...placeBoulders(WORLD_SEED, ORIGIN_START, trees)]);
}

/**
 * Build the sky, light, haze, ground and chunk field, and add them to the scene.
 *
 * Args:
 *   scene (THREE.Scene): where everything goes.
 *   renderer (THREE.WebGLRenderer): for the reflection environment and texture filtering.
 *   clearance (number): how far the head keeps outside an obstacle.
 *   start (StartPose): where the centipede starts: the chunks place nothing on its body.
 *   assets (string): where the page's static files are served from (Vite's BASE_URL): the bark's textures.
 *   layout (TreeLayout): the world's placed tree layout, already validated against `start`.
 *
 * Returns:
 *   World: the world.
 */
export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, clearance: number, start: StartPose, assets: string, layout: TreeLayout): World {
  // The reflection map is only needed when a frame is drawn, not while simulating a walk.
  scene.environment = null;
  const sky = newSkyState();
  const horizonColor = sky.horizon.clone();
  scene.background = horizonColor;
  scene.fog = null;
  // sky: continuous golden-violet dusk to starlit moonlit night dome with drifting twilight clouds,
  // low setting dusk sun, rising silver moon, and two-layer procedural twinkling starfield
  const skyUniforms = {
    zenith: { value: sky.zenith.clone() },
    horizon: { value: horizonColor.clone() },
    ground: { value: sky.ground.clone() },
    sunColor: { value: new THREE.Color(SKY.sun) },
    sunDir: { value: SKY.sunDirection.clone() },
    moonColor: { value: new THREE.Color(SKY.moon) },
    moonDir: { value: SKY.moonDirection.clone() },
    night: { value: 0 },
    uTime: { value: 0 },
  };
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: skyUniforms,
    vertexShader: "varying vec3 vDir; void main() {"
      + " vDir = normalize(position);"
      + " gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunColor; uniform vec3 sunDir;"
      + " uniform vec3 moonColor; uniform vec3 moonDir; uniform float night; uniform float uTime; varying vec3 vDir;"
      + " float starHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }"
      + " float starLayer(vec2 uv, float scale, float thresh, float speed) {"
      + "   vec2 cell = floor(uv * scale); vec2 f = fract(uv * scale) - 0.5;"
      + "   float rnd = starHash(cell); float on = step(thresh, rnd);"
      + "   vec2 jitter = vec2(starHash(cell + 1.3), starHash(cell + 2.7)) - 0.5;"
      + "   float dist = length(f - jitter * 0.45);"
      + "   float twinkle = 0.65 + 0.35 * sin(uTime * speed + rnd * 62.8318);"
      + "   return on * smoothstep(0.19, 0.025, dist) * twinkle;"
      + " }"
      + " void main() { vec3 d = normalize(vDir); float h = d.y;"
      + " vec3 sky = h >= 0.0 ? mix(horizon, zenith, pow(h, 0.48)) : mix(horizon, ground, pow(-h, 0.45));"
      + " float duskVis = 1.0 - smoothstep(0.05, 0.75, night);"
      + " float nightVis = smoothstep(0.15, 0.85, night);"
      + " float sunAz = max(dot(normalize(d.xz + vec2(1e-5)), normalize(sunDir.xz)), 0.0);"
      + " float sunsetBand = smoothstep(0.42, 0.0, abs(h)) * pow(sunAz, 1.8) * duskVis;"
      + " sky = mix(sky, vec3(0.95, 0.54, 0.32), sunsetBand * 0.68);"
      + " float cloudBand = smoothstep(0.03, 0.16, h) * smoothstep(0.95, 0.52, h);"
      + " vec2 cuv = d.xz / (max(h, 0.05) + 0.22) + vec2(uTime * 0.008, uTime * 0.004);"
      + " float c1 = sin(cuv.x * 1.4 + sin(cuv.y * 1.1)) * cos(cuv.y * 1.3 - cos(cuv.x * 0.9));"
      + " float c2 = sin(cuv.x * 2.9 - cuv.y * 2.3) * 0.35;"
      + " float clouds = smoothstep(0.18, 0.78, c1 * 0.65 + c2 + 0.25) * cloudBand;"
      + " float sunDot = max(dot(d, sunDir), 0.0);"
      + " float moonDot = max(dot(d, moonDir), 0.0);"
      + " vec3 duskCloud = mix(vec3(0.68, 0.56, 0.72), sunColor, 0.52 * pow(sunDot, 1.8));"
      + " vec3 nightCloud = mix(vec3(0.08, 0.12, 0.24), moonColor * 0.42, 0.45 * pow(moonDot, 3.0));"
      + " vec3 cloudCol = mix(duskCloud, nightCloud, night);"
      + " sky = mix(sky, cloudCol, clouds * mix(0.58, 0.36, night));"
      + " sky += sunColor * duskVis * (0.36 * pow(sunDot, 8.0) + 0.9 * smoothstep(0.994, 0.9988, sunDot));"
      + " sky += moonColor * nightVis * (0.24 * pow(moonDot, 16.0) + 1.15 * smoothstep(0.9972, 0.9992, moonDot));"
      + " vec2 suv = d.xz / (max(h, 0.0) + 0.35);"
      + " float starMask = smoothstep(0.05, 0.22, h) * nightVis * (1.0 - clouds * 0.7);"
      + " float s1 = starLayer(suv, 18.0, 0.91, 2.2);"
      + " float s2 = starLayer(suv, 42.0, 0.93, 3.6);"
      + " vec3 starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.78), starHash(floor(suv * 18.0) + 9.1));"
      + " sky += starTint * (s1 * 2.1 + s2 * 1.35) * starMask;"
      + " gl_FragColor = vec4(sky, 1.0);\n"
      + " #include <tonemapping_fragment>\n"
      + " #include <colorspace_fragment>\n }",
  }));
  skyDome.name = "skyDome";
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(DUSK_SKY.hemiSky, DUSK_SKY.hemiGround, DUSK_SKY.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(DUSK_SKY.keyLight, DUSK_SKY.keyIntensity);
  sun.castShadow = true;
  const viewSize = renderer.getSize(new THREE.Vector2());
  const shadowSize = shadowMapSize(viewSize.x, viewSize.y);
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 0.5; sc.far = 30;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // ground: one mesh that follows the camera's target, its height, slope, shading and texture all
  // taken from world position on the GPU, so it is the same ground wherever it is drawn
  const soil = soilCanvas();
  const soilTex = canvasTexture(soil, true, renderer.capabilities.getMaxAnisotropy());
  soilTex.wrapS = soilTex.wrapT = THREE.RepeatWrapping;
  // the rocks' bump texture: the same grain, at the scale it had on the rock meshes' own uvs
  const bumpTex = canvasTexture(soil, false, 1);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(43, 43);
  const groundBump = canvasTexture(soil, false, 1);
  groundBump.wrapS = groundBump.wrapT = THREE.RepeatWrapping;
  const groundGeo = groundGeometry();
  const groundMat = new THREE.MeshStandardMaterial({ map: soilTex, bumpMap: groundBump, bumpScale: 2.2, roughness: 0.96, vertexColors: true });
  groundMat.onBeforeCompile = (shader): void => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${TERRAIN_GLSL}\n${SOIL_SHADE_GLSL}`)
      .replace("#include <uv_vertex>", [
        "vec2 wxz = ( modelMatrix * vec4( position, 1.0 ) ).xz;",
        "#include <uv_vertex>",
        `vMapUv = wxz / ${SOIL_TILE.toFixed(1)};`,
        "vBumpMapUv = vMapUv;",
      ].join("\n"))
      .replace("#include <color_vertex>", `#include <color_vertex>\nvColor = vec3( soilShade( wxz ) ) * ${SOIL_TINT_GLSL};`)
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = terrainNormal( wxz );")
      .replace("#include <begin_vertex>", "vec3 transformed = vec3( position.x, terrainHeight( wxz ), position.z );");
  };
  const soilMesh = new THREE.Mesh(groundGeo, groundMat);
  soilMesh.receiveShadow = true;
  soilMesh.frustumCulled = false;
  scene.add(soilMesh);

  const rocks: Obstacle[] = [];
  const ground = new Ground(layout);
  const chunks = new ChunkField(scene, rocks, clearance, bumpTex, WORLD_SEED, ground, start);
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  const bark = barkSet(TREE_SCAN_IDS, assets, renderer, soilTex);
  const materials = new Map<string, THREE.MeshStandardMaterial>([
    ...bark.materials.entries(),
    ...boulderMaterials(anisotropy).entries(),
  ]);
  const trees = new TreeField(scene, layout, materials);

  return {
    sun, hemi, sky, rocks, chunks, trees, ground, barkLoaded: bark.loaded,
    disposeBark: bark.dispose,
    place(camera, focus, t = 0): void {
      sampleSky(t, sky);
      horizonColor.copy(sky.horizon);
      skyUniforms.zenith.value.copy(sky.zenith);
      skyUniforms.horizon.value.copy(sky.horizon);
      skyUniforms.ground.value.copy(sky.ground);
      skyUniforms.night.value = sky.night;
      skyUniforms.uTime.value = t;
      sun.color.copy(sky.keyColor);
      sun.intensity = sky.keyIntensity;
      hemi.color.copy(sky.hemiSky);
      hemi.groundColor.copy(sky.hemiGround);
      hemi.intensity = sky.hemiIntensity;
      if (scene.environment === null) {
        // Bake the twilight sky gradient once, immediately before the first rendered frame.
        const skyTop = new THREE.Color(SKY.zenith), skyHorizon = new THREE.Color(SKY.horizon), skyLow = new THREE.Color(SKY.ground);
        const envScene = new THREE.Scene();
        envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
          side: THREE.BackSide,
          uniforms: { top: { value: skyTop }, hor: { value: skyHorizon }, low: { value: skyLow } },
          vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
          fragmentShader: "uniform vec3 top; uniform vec3 hor; uniform vec3 low; varying vec3 vP;" +
            "void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.6)) : mix(hor, low, pow(-h, 0.4));" +
            "gl_FragColor = vec4(c, 1.0); }",
        })));
        const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 8), new THREE.MeshBasicMaterial({ color: SKY.sun }));
        sunDisc.position.copy(SKY.sunDirection).multiplyScalar(9);
        envScene.add(sunDisc);
        scene.environment = new THREE.PMREMGenerator(renderer).fromScene(envScene, 0.03).texture;
      }
      bark.uploadOne();
      soilMesh.position.set(Math.round(focus.x / CHUNK) * CHUNK, 0, Math.round(focus.z / CHUNK) * CHUNK);
      skyDome.position.copy(camera.position);
    },
    resetEnvironment(): void {
      if (scene.environment !== null) {
        scene.environment.dispose();
        scene.environment = null;
      }
    },
  };
}
