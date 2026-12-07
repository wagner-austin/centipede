/**
 * The forest floor: light and sky, a ground that is everywhere, the chunks of boulders, seedlings,
 * stones, grass, grit and leaf litter made around the centipede as it goes (chunks.ts), and the
 * world's great scanned trees (tree-layout.ts, tree-field.ts), stood round the game's own start
 * wherever this centipede starts. The world is WORLD_SIZE across and wraps round seamlessly
 * (terrain.ts).
 */
import * as THREE from "three";
import { boulderMaterials, placeBoulders } from "./boulders.js";
import { canvasTexture, paint } from "./canvas.js";
import { CHUNK, ChunkField } from "./chunks.js";
import { Ground } from "./ground.js";
import { groundGeometry } from "./ground-mesh.js";
import { newOcclusionUniforms, updateOcclusionUniforms, type OcclusionUniforms } from "./occlusion.js";
import type { Obstacle } from "./rocks.js";
import { ORIGIN_START, type StartPose } from "./start.js";
import { SOIL_SHADE_GLSL, SOIL_TILE, SOIL_TINT_GLSL } from "./soil.js";
import { TERRAIN_GLSL } from "./terrain.js";
import { barkSet } from "./tree-bark.js";
import { TreeField } from "./tree-field.js";
import { SCANS, TreeLayout, placeTrees } from "./tree-layout.js";
import { seededRandom } from "./world/random.js";

export const WORLD_SEED = 0;           // the one world the game is played in: every chunk's layout is drawn from it
/**
 * Daylight forest-clearing sky palette shared by the visible sky dome and baked reflection
 * environment so specular highlights match the visible sky.
 */
export const SKY = {
  zenith: 0x2b6bc4,
  horizon: 0xa8cbe8,
  ground: 0x4a3a2a,
  sun: 0xfff1d0,
  sunDirection: new THREE.Vector3(4.5, 7, 3.5).normalize(),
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
  /** Every obstacle in the chunks that exist, shared with steering, legs and butterflies. */
  readonly rocks: Obstacle[];
  readonly chunks: ChunkField;
  /** The trees as drawn, built round the centipede as it goes. */
  readonly trees: TreeField;
  /**
   * When the trees' bark textures are in (tree-bark.ts's BarkSet), until which the bark draws black:
   * null, or BARK_TEXTURE_FAILED naming every one that failed.
   */
  readonly barkLoaded: Promise<string | null>;
  /** Soil, stones and trees: what everything touches. */
  readonly ground: Ground;
  /** Live camera-to-centipede occlusion cut-out uniforms shared by bark and boulder materials. */
  readonly occlusion: OcclusionUniforms;
  /** Prepare the reflection environment, ground, sky, and occlusion cut-out for a rendered frame. */
  place(camera: THREE.Camera, focus: THREE.Vector3): void;
  /** Drop the baked reflection environment so the next rendered frame re-bakes it after WebGL context restoration. */
  resetEnvironment(): void;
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
  const horizonColor = new THREE.Color(SKY.horizon);
  scene.background = horizonColor;
  scene.fog = null;
  // sky: sunlit sky-blue horizon rising to a deep daylight blue zenith with procedural daylight
  // clouds and a warm solar glow; standard clip coordinates keep it inside [near, far] on every GPU
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(SKY.zenith) },
      horizon: { value: horizonColor.clone() },
      ground: { value: new THREE.Color(SKY.ground) },
      sunColor: { value: new THREE.Color(SKY.sun) },
      sunDir: { value: SKY.sunDirection.clone() },
    },
    vertexShader: "varying vec3 vDir; void main() {"
      + " vDir = normalize(position);"
      + " gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunColor; uniform vec3 sunDir; varying vec3 vDir;"
      + " void main() { vec3 d = normalize(vDir); float h = d.y;"
      + " vec3 sky = h >= 0.0 ? mix(horizon, zenith, pow(h, 0.5)) : mix(horizon, ground, pow(-h, 0.45));"
      + " float cloudBand = smoothstep(0.03, 0.16, h) * smoothstep(0.95, 0.52, h);"
      + " vec2 cuv = d.xz / (max(h, 0.05) + 0.22);"
      + " float c1 = sin(cuv.x * 1.4 + sin(cuv.y * 1.1)) * cos(cuv.y * 1.3 - cos(cuv.x * 0.9));"
      + " float c2 = sin(cuv.x * 2.9 - cuv.y * 2.3) * 0.35;"
      + " float clouds = smoothstep(0.18, 0.78, c1 * 0.65 + c2 + 0.25) * cloudBand;"
      + " float sunDot = max(dot(d, sunDir), 0.0);"
      + " vec3 cloudCol = mix(vec3(0.92, 0.95, 1.0), sunColor, 0.25 * pow(sunDot, 3.0));"
      + " sky = mix(sky, cloudCol, clouds * 0.72);"
      + " sky += sunColor * (0.28 * pow(sunDot, 12.0) + 0.95 * smoothstep(0.9965, 0.9992, sunDot));"
      + " gl_FragColor = vec4(sky, 1.0);\n"
      + " #include <tonemapping_fragment>\n"
      + " #include <colorspace_fragment>\n }",
  }));
  skyDome.name = "skyDome";
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  scene.add(new THREE.HemisphereLight(0xcfdcec, 0x4a3826, 0.55));
  const sun = new THREE.DirectionalLight(0xffe2b8, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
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
  const occlusion = newOcclusionUniforms();
  const bark = barkSet(SCANS.map(s => s.id), assets, anisotropy, soilTex, occlusion);
  const materials = new Map<string, THREE.MeshStandardMaterial>([
    ...bark.materials.entries(),
    ...boulderMaterials(anisotropy, bumpTex, occlusion).entries(),
  ]);
  const trees = new TreeField(scene, layout, materials);

  return {
    sun, rocks, chunks, trees, ground, occlusion, barkLoaded: bark.loaded,
    place(camera, focus): void {
      if (scene.environment === null) {
        // Bake the same sky gradient once, immediately before the first rendered frame.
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
      soilMesh.position.set(Math.round(focus.x / CHUNK) * CHUNK, 0, Math.round(focus.z / CHUNK) * CHUNK);
      skyDome.position.copy(camera.position);
      updateOcclusionUniforms(occlusion, camera.position, focus);
    },
    resetEnvironment(): void {
      if (scene.environment !== null) {
        scene.environment.dispose();
        scene.environment = null;
      }
    },
  };
}
