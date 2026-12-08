# Ancient trees at true scale

The operator, 2026-11-27: "ok can we make like a huge tree? or even some huge trees? like scale to
the houde cebtipede. or is that too much processing? like nice twisty maple or oak trees, ancient,
large branches, realistic. and tge centipede can walk up them."

He chose true scale over shrunk trees, and the trees first with climbing after. Asked by the Codex
reviewer, he added: "ok perfect and itll be able to go upside down? and also the leaves will hang a
little if the centipede is on the leaf?"

Before a Claude worker builds any part, a Codex session reviews and audits it.

**Revision 9** delivers the operator's 2026-12-06 world-feel, performance, butterfly, tree-grove, and climbable-boulder updates (board tasks `6482bea7`, `dc9d41ca`, `901b0615`, `88eb7808`, `71227911`, `ab11e647`, `4dfb2793`, `d0267424`, `fff7b690`, `819fce0f`, `6ef80926`, `795f4884`, and `fa24658b`):
- **Large climbable boulders of varying sizes (`fa24658b`):** adds `src/boulders.ts` generating four closed, welded, star-shaped rooted-outcrop `ScanModel` archetypes (`boulder_01` medium granite ~5 u tall, `boulder_02` broad stepped slab ~6.3 u tall, `boulder_03` large rugged boulder ~10.6 u tall, `boulder_04` giant mossy outcrop ~15.6 u tall; 720 triangles each, 0 open edges, 0 self-crossings, monotonic `Math.tanh` plateau crowns, gentle base flare eliminating acute soil overhangs) with cached procedural granite/moss PBR materials. Places 34 varied boulders across the 16 groves (`BOULDER_ID_BASE = 1000`, `BOULDER_SCALE = 0.44..0.56`) with all four showcase sizes visibly flanking spawn while staying clear of `ORIGIN_START`, every fixed route, the `open` clearing beyond `LOAD_MARGIN`, every tree trunk, and each other. Extends `SurfaceKind` with `SurfaceKind.Boulder` and `isClimbSurface()` so boulders share the unified 3D climbing, steering (`ELEVATED_BOULDER = 1`), camera, antenna-sensing, prop-exclusion, single-part streaming (`tree-mesh.ts`), and wrap pipeline.
- **Smaller, denser 4-species tree groves (`795f4884`):** bundles two additional CC0 Poly Haven scans (`island_tree_03` and `quiver_tree_01`) alongside `island_tree_01` and `island_tree_02` via `scripts/tree-scans.ts` and `scripts/trees-import.ts` (`BURIED = 0.02`, `SOIL_LINE = { island_tree_01: 0.05, island_tree_02: 0.06, island_tree_03: 0.03, quiver_tree_01: 0.05 }`). Shrinks and varies tree scale to `SCALE = { lo: 0.38, hi: 0.48 }` with `WOOD_REACH = 0.12` m (keeping `woodReach >= 6.08 > 5.915` feeler reach at `BUG_SCALE = 1.2` and `gridMargin >= 25.33 > START_CLEAR`) and places sixteen 3-tree groves (`GROVE_TREES = 3`, `GROVE_RADIUS = 82..112`, `TREE_JITTER = 55`, 48 trees total) so three distinct species stand visibly ahead on frame 1 while wide clearings (`open` route 316 units clear, beyond `LOAD_MARGIN = 280`) remain between groves. Also bounds-guards `deepInWood` against `columnKey` aliasing past `HASH_BIAS`.
- **Rarer, larger, livelier butterflies in clearings and trees (`6ef80926`):** lowers `WILD` to `3` across a wider `16..78` spawn ring (`LET_GO = 115`), raises `WILD_SCALE = 2.4` and `ROAM_SPEED = 3.2`, spawns and roams wild butterflies up in nearby tall tree canopies (`Flock.spawnInTree`, `keepOffWood`, bark resting), and caps riding companions at `COMPANIONS = 3` smoothly scaling down to `COMPANION_SCALE = 1.0`.
- **Performance, stability, and polish (`6482bea7`..`819fce0f`):** faster larger centipede without rear, spiral-free W-held sapling climb (`dc9d41ca`), wrap-frame mesh draw order (`901b0615`), natural probing antennae + bark ray early-out (`88eb7808`), constructor `START_IN_TREE` validation (`71227911`), single frame `try/catch` fault boundary (`ab11e647`), `d === 0` rock repulsion guards + 16-direction deflection sweep (`4dfb2793`, `d0267424`), deferred unseen intermediate swing arcs (`fff7b690`, 5.68 ms mean trunk-climb tick with exact 0.0 parity), and 5-stage incremental chunk building (`819fce0f`, `chunkMs` p95 = 3.8 ms, p99 = 4.6 ms).

**Revision 8** fixes top-of-tree lag spikes, thin-branch deadlocks, flat branch-top phantom ground
collisions, and far-side branch flip crashes, and adds live anomaly telemetry with a "Stuck?"
recovery button from the operator's 2026-12-06 playtest at `17c8920` (board task `5a5b2e32`):
- **Bark-first `Surface.nearest`:** queries `woodNearest` before `fieldNearest` and bounds the soil
  height-field cone test by `Math.min(reach, bark) * FIELD_CONE`. With `Body.drop` passing
  `reach = Infinity` high up a tree (`y = 81.6` on `island_tree_01`), frame 396 dropped from
  `234.9 ms` (`221.5 ms` across 110 `Surface.nearest` calls) to `13.9 ms` (`1.0 ms` across 110
  calls, 221x faster) with identical geometry and tie-breaking.
- **No thin-branch deadlocks or phantom ground collisions:** `Centipede.step` keeps elevated bark
  (`y > terrainHeight + 6`, past `CONTACT_CAP` walkable root flares) in 3D bark steering even on
  flat branch tops (`ny >= FLOOR_UP`), `Body.findNearRocks` skips floor boulders more than
  `NEAR_ROCKS` below `mid.y`, and `Centipede.step` applies a `0.15` bark-only rescue creep floor
  when `Gait.propulsion(D) === 0` at a thin tip so turning and backing off never deadlock (reducing
  `island_tree_01` `angle = 1.5` zero-planted streak from permanent deadlock at `f = 1136` to 2
  frames with `legIn = 0`, `belly = 0`, `stretch = 0`).
- **Continuous far-side steering:** `Steering.wishTurn` projects the screen push directly onto `n`'s
  tangent plane when `1 + d.up · n < 1e-6` instead of throwing an uncaught `STEER_WISH_OPPOSED`
  mid-frame (keeping `wishAlong`'s explicit refusal intact).
- **Live telemetry & "Stuck?" reset:** `src/telemetry.ts` and `src/telemetry-store.ts` maintain a
  pre-allocated 120-frame ring buffer and 60-event anomaly ring (detecting `> 33 ms` spikes,
  `> 50 ms` bursts / `> 100 ms` severe spikes with `bugMs`/`chunkMs`/`treeMs`/`renderMs` breakdown,
  auto-stuck driven windows, clipping bursts, WebGL context losses, faults, and uncaught errors),
  persisted to `localStorage` (`centipede.telemetry.v1`), inspectable via `?telemetry` HUD and
  `window.__centipedeTelemetry`, with optional validated `navigator.sendBeacon` delivery
  (`?telemetryEndpoint=`). Clicking the top-right `#stuck` button captures a reproducible bundle
  before resetting pose and camera cleanly to `ORIGIN_START`.

**Revision 7** eliminates camera jitter/bulge snaps, background-resume freeze/lag, and reload
position resets from the operator's 2026-12-05 playtest at `712b8e5` (board task `9c6c8287`):
- **Smooth camera without bulge snaps:** `OrbitCam` exponentially smooths `goalUp` (`UP_SMOOTH_RATE = 6`),
  lifts steep targets continuously to `TARGET_CLEAR = 0.55` (clearing cresting bulges such as frame 221's
  `0.27` clearance so `t = 1` does not snap 23 units), bisects following `reach()` continuously inside
  the hit step, eases `armReach` exponentially on both pull-in (`PULL_IN_RATE = 10`) and release
  (`REACH_EASE_RATE = 3`), and lifts `camera.position` continuously out of bark instead of discrete
  `ARM_STEP` sawtooth steps.
- **Background-resume & WebGL recovery:** `src/loop.ts` pauses `rAF` and stops the clock on
  `visibilitychange` (`doc.hidden`) and `webglcontextlost` (`e.preventDefault()`), resets the clock
  and re-bakes the PMREM environment (`World.resetEnvironment()`) on `webglcontextrestored` /
  `pageshow` / visible resume, and lowers `MAX_STEP` from `1/20` (9 physics sub-steps) to `1/30`
  (at most 6 sub-steps) to prevent mobile resume lag spirals.
- **Reload pose persistence:** `src/store.ts` (`BrowserPoseStore`, `centipede.pose.v1`) and
  `src/loop.ts` save the centipede's latest safe ground pose (clear of tree walls by `BODY_BACK`)
  plus camera orbit `(az, el, dist)` periodically and on hide/pagehide, restoring them on refresh
  when no `?route=` query is present.

**Revision 6** fixes sapling climb performance, camera framing, and skybox visibility from the
operator's 2026-12-05 live playtest at `621f6ea` (board task `e92fc919`, rulings
`c9abff8e` and `ad837a19`):
- **Triangle hash & bark contact:** decouples `HASH_CELL = 0.02` m (1.2 to 1.5 units, dropping
  average triangles per occupied hash cube on the start tree from 38.6 to 5.7 and max from 262 to
  69) from `WOOD_REACH = 0.10` m (`woodReach` stays 6.0 to 7.3 units, covering full feeler and leg
  span; `WOOD_SPAN = (WOOD_REACH + 0.5 * HASH_CELL) * sqrt 2`). `barkNearest` searches expanding
  cubic shells from shell 0 outward and skips empty `WOOD_REACH` macro-cubes, `barkCast`
  deduplicates triangles across adjacent cubes, `seamNearest` prunes buried sub-triangles with an
  exact `O(r^2)` tangent-plane slab clip plus early `slide`, `TreeLayout` caches 32 1-Lipschitz
  `signedBalls` (with certified empty balls and squared-distance bounds), `feeler-bark` uses exact
  single-pass `barkSegmentClear`, and `Body.liftOver` / `Surface.cast` prune wood rays against
  `woodSignedLower`. Measured in headless Chromium on `route=foot` with `W` held (`360` frames):
  climbing tick median dropped from 27.6 to 11.0 ms (CPU-profile average 17.5 to 7.2 ms),
  `woodNearest` from 4,427 to 717 calls/tick, and measured triangles from 36,561 to 4,039/tick.
- **Level world-up camera & framing:** `OrbitCam` keeps a permanent level world-up horizon
  `(0, 1, 0)` (zero surface-normal tilt; 0 deg/frame vs 0.92 deg/frame median at `621f6ea`), lifts
  lagged climbing targets clear of bark by `BARK_MARGIN` along `goalUp` (eliminating 171
  target-in-wood frames and 81 close zoom-in frames under 1.5 units), and orbits smoothly around
  steep trunks outside a 60-degree open-side cone (`ORBIT_OPEN_ANGLE`) unless the user is dragging.
  `cameraWish` passes the view plane (`arm`, `screenUp`) into `wishAlong`. Default camera framing
  pulls back to `START = { az: 2.8, el: 0.28, dist: 24 }` (`MAX_DIST = 34`, removing the desktop
  aspect zoom-in shrink) and opens `MIN_EL = -0.75` (clamped above `terrainHeight + 0.4`) so the
  player can look up into the trees and sky.
- **Visible daylight skybox:** `skyDome` drops `gl_Position = p.xyww` (which sits on the WebGL
  far-clip boundary `z_ndc = 1.0`), uses a daylight blue zenith (`0x2b6bc4`) and sky-blue horizon
  (`0xa8cbe8`) with procedural clouds, and lightens `FOG_DENSITY` from `0.012` to `0.008`.

**Revision 5** sets the trees to a young tree / sapling's size. On 2026-12-05 the operator said the
ancient-oak trees of revision 4 were far too big ("oh the trees are wayyy too big btw.", board
ruling e3539820), and after being offered an ordinary mature tree (about a quarter), a young tree /
sapling (about a tenth, 25 to 40 units across), a twig (about a thirtieth) or a slider, chose the
sapling size ("also the sapling size is the best size for the trees", board ruling 79f93c16). The
scans are real trees in their own metres (Island Tree 01's narrowest girth at or below 1.5 m is
1.56 m, Island Tree 02's 1.42 m, read off the shipped trunk meshes over their soil lines), so the
scale over a scan's own size is now 0.45 to 0.55, giving trunks 27.2 to 36.5 units (20 to 27 cm)
across, inside the 25 to 40 unit sapling range. The tape is read as the Ancient Tree Inventory
reads it, the narrowest girth at or below 1.5 m, because at this size the scans fork below 1.5 m.
Every scale-derived parameter is re-derived from one source: 16 trees on a 500-unit grid (jitter
70), LOAD_MARGIN 280 and far plane 400 (bark haze re-derived from LOAD_MARGIN), scan-metre contact
grid cell GRID_RES 0.01 (0.60 to 0.73 units), GRID_MARGIN 0.50 (30 to 37 units), and HASH_CELL 0.10
(woodReach 6.0 to 7.3 units, covering full feeler and leg span), while SOIL_LINE, BURIED (0.60 to
0.73 units below the soil line against a worst terrain delta of 0.42 units), CONTACT_CAP (4.5 to
5.5 units), START_CLEAR (25 units), and DETAIL_TILE (1 m) stay set from their owning sources. Board
task 0703982f.

**Revision 4** replaces the procedural trunk and roots with scanned real trees. The operator opened
the procedural build on the S23 on 2026-11-28 and said: "this looks lnothing like a tree? its like
got random ridges that look terrible, its white? why cant we get a good quality tree moxel nad blow
it up ?" Given a scan or slime's blocky tree, he chose: "i want relaistic tree". He rejected a
Sketchfab oak scan ("looks like garbo sorru. what about these :
https://polyhaven.com/models/nature/trees"). Shown two Poly Haven trees rendered at true scale
beside a centipede stand-in, and asked whether to scale them to ancient-oak size, he answered:
"mized. and ya true size".

The sections changed are One shape, Stage one's Shape, the Decided tables, Traversal, the mesh and
draw budgets, the fixed routes and Tests. Renders of the first scanned build through the real Game
changed three things more: placement (four trees on a 1000-unit grid, the start tree stood by its
nearest bark), the haze and far plane, and the soil line. The operator's request of 2026-11-28 added
close-up bark and the soil blend (all in "Revision 4: what the scan sets"), and the ground and gravel
work of board task cf298996 (src/ground-mesh.ts, src/gravel-detail.ts) is integrated beside it. The
frame-time pass mark and stages two and three stand as they were.

**Revision 3** records stage one's sources, chosen values, tolerances and budgets before their
checks are built (section "Stage one, decided"), as the Codex PASS on board task c62be94a asked,
and makes its two corrections: the far plane's owner, and the oracle sentence.

**Revision 2** takes in:
- Codex review 5085c545 and the source audit on board task 0f95df09's thread;
- the operator's follow-up, recorded on 85ccf7b7's thread.

The work is three tasks, each waiting on the one before:
1. the trees;
2. climbing, upside down included;
3. leaves that yield under the centipede.

## Scale

The code labels its unit a metre, but the centipede sets the scale. The body is about 4 units:
SPACING 0.27 times 15 segments, plus the head (src/dimensions.ts). An adult house centipede's body is
about 3 cm, so 1 unit is about 0.75 cm, and the arithmetic below is conditional on that.

Revisions 1 to 3 named the species English oak (Quercus robur) and sycamore maple (Acer
pseudoplatanus). Since revision 4 the trees are two scans of neither, the operator's choice (Stage
one, Shape), at the ancient-oak girth. The table is kept as revision 1 wrote it, for the record; its
leaf row is stage three's.

| Thing | Value | Units | Kind |
|---|---|---|---|
| Mature English oak height | 20 to 40 m (RHS plant record 14294) | 2700 to 5300 | sourced |
| Ancient oak trunk at chest height | about 1.5 m across | about 200 | to be sourced before it becomes a test value |
| Buttress root height where it leaves the trunk | 30 to 60 cm | 40 to 80 | art parameter until sourced |
| Bark furrow depth | 2 to 5 cm | 3 to 7 | art parameter until sourced |
| Fallen leaf | 10 to 15 cm | 13 to 20 | to be sourced |
| Branch count, twist, fork angles | chosen | | art parameters, never "botanical truth" |

A test's expected value is either from a cited source or named in the test as a chosen parameter
with its reason. "Ancient, twisted, realistic" is not proved by numbers: it gets a reproducible
visual review. Fixed seed, route and camera, screenshots at centipede height, shown to the
operator on the S23.

## What the view really is

Three separate facts, stated apart:
- **Chunk coverage.** Chunks are 25 units and a 5 x 5 block is drawn, so props reach about 50 units
  (src/chunks.ts).
- **Fog.** Exponential-squared with density 0.012 (src/world.ts). Using three.js's fog_fragment
  formula, the blend at 50 units is 1 - exp(-(0.012 x 50)^2), about 30%. That leaves 70% of the scene
  showing, so 50 units is not a cutoff. At 150 units the blend is about 96%.
- **Camera far plane.** Constructed in src/game.ts (the PerspectiveCamera's far argument): 160 units
  until revision 4, which moves it to 480 with the trees' load margin ("Revision 4: what the scan sets").

A trunk 200 units across is a curved bark cliff beside the centipede. The crown is out of sight from
the ground, but not once the centipede climbs toward the branches: climbing needs near detail up
there too, so "never seen" cannot mean "never built".

## One shape for drawing and for contact

Every query a foot, leg, body, antenna, butterfly or camera makes against a tree answers from one
authoritative tree shape. Contact never uses a second, simplified copy that can drift from what is
drawn.

Since revision 4 that shape is a scanned trunk mesh (Stage one, Shape), placed, turned and scaled
per tree. The drawn meshes are that mesh. The contact grids
(surface height, steep-face walls, distance to them) are derived from it when a tree loads, by the
grid rasterizer, dilation and slope limit src/stones.ts already uses for stones, lifted into a
module both share rather than copied. Nothing about the trunk's shape is written down twice.

- **Stage one (trees).** The query answers what today's height-based contract asks: surface height
  under a point, and whether a point is inside. These production queries are never the tests'
  oracle: contact is judged against the delivered meshes, read back from their geometry (Tests).
- **Stage two (climbing).** The query returns a local contact point, the surface normal and a stable
  surface identity (which trunk part, limb or branch). The normal can point any way, downward
  included.

A scalar world-Y height cannot describe a vertical trunk or an undercut. So the stage-one contract is
a restricted view of the shape, never the shape itself.

## Stage one: the trees (board task d393dcda, refiled from c62be94a and 0f95df09)

**Progress, 2026-11-29.**
- On main (c425ee1):
  - the scanned trunks' shape, scan, mesh, bark skin and wall field;
  - the reads of `at()` outside the wiring's files, now through `held()`;
  - trail.ts's segment search, now util.ts's `firstAtLeast`.
  - Each batch passed make check on the fleet with no surviving mutant.
- Not on main:
  - **The wiring.** It stands the trees in the Game and keeps every part off their bark. It is
    published as branch `trees-wired` (4500e1a, five commits on 1d074e2) and rebases cleanly onto
    c425ee1. Its fleet check (939631d1) passed 1747 tests at 100% coverage, but its 327 mutants ran
    past the shared Stryker runner's 900-second whole-run bound, so it has no mutation verdict.
    Board task 38dc65fb, which removes that bound, has to ship before the wiring can land as one
    stage.
  - **The eight acceptance files** for A1 to A4, with their bark oracle and section helpers. They
    are published as branch `trees-accept` (56b8313, on 4500e1a). All are green against the wiring,
    one file at a time. They land as a test-only stage after the wiring.
- Still to do after the wiring:
  - remove `at()` from the wiring's files and tests, and delete it from util.ts;
  - re-measure S23 frame time on the deployed build (A3).

1. **Placement.**
   - Trees are wider than chunks, so they are placed at world level: a few per world, from
     WORLD_SEED on a coarse grid that wraps like everything else.
   - Each tree keeps a stable identity across the wrap and chunk reloads, with no duplicate and no
     vanishing contact.
   - Chunks place no boulder, stone, tuft or seedling on any tree's bark. Butterflies spawn, rest
     and fly outside bark.
   - Clearance from the start (fromStart) is measured from every cell of a tree's bark, not the
     trunk's centre.
2. **Shape (revision 4: scanned trunks).**
   - The trunks are Poly Haven's Island Tree 01 and Island Tree 02: scanned by Rob Tuytel, cleaned
     up by Rico Cilliers, released CC0 (polyhaven.com/a/island_tree_01, /a/island_tree_02). Each
     glTF holds three meshes: the trunk with its main limbs (19,345 and 15,219 vertices), the
     branches, and the leaves.
   - A script under scripts/ downloads each tree's glTF by its Poly Haven files hash and checks
     every file's size. It writes the committed asset: the trunk mesh in a plain binary of positions
     in metres, normals, UVs and indices, its diffuse, normal and ARM textures, and a manifest with
     the source URLs, the files hash and each output's sha256. The conversion repeats from the
     download, and nothing is edited by hand.
   - The game decodes the trunk binary when it builds, so contact exists from the first frame.
     Textures load as images and only change how the bark looks.
   - The two trees alternate through the world, each at its own seeded turn and scale.
   - The branch and leaf meshes are not shipped in stage one. From the floor, at revision 4's scale,
     they sat above the far plane. They come with climbing. Since revision 5 each sapling trunk
     with its main limbs stands 156 to 249 units tall, inside the 400-unit far plane, so its limbs'
     tops are in view from the floor until the crown ships.
   - These trees are not oaks or maples (Poly Haven has neither). The operator chose them, so A1's
     species and the RHS height ranges no longer describe the trees. Since revision 5 the scale
     target is the sapling size he chose (25 to 40 units across), not the ancient-oak girth range.
3. **Traversal before climbing.**
   - The scanned trunks are steep from the soil up (Traversal (revision 4)): the centipede walks
     the soil round them. The route rules are stated numerically: the steepest slope the gait
     stands on, and the clearance kept.
   - The trunk is an obstacle the head steers round, as boulders are (src/steering.ts), until
     climbing exists.
4. **Parts and culling.**
   - Near bark is split by height and around the circumference. Height bands alone would leave a
     mesh and bound about 200 units wide around each band.
   - Limbs are split along their length, by rings outward (Mesh and draw budgets), where their
     bounds would otherwise span the view.
   - Stage one ships the four scanned trunks with their main limbs and no crown: the scans' branch
     and leaf meshes come with stages two and three.
   - Bark is one-sided (FrontSide, three.js's default back-face culling); only stage three's leaf
     cards may be two-sided.
   - A draw-call and resident-geometry budget is set before building, since tiny parts cost too.
   - Seams between parts are continuous. Detail transitions are checked for popping at the real fog
     and far-plane settings.
   - Occlusion culling, which three.js lacks, is built only if the frame-time measurement shows it
     is needed.
5. **The camera at the bark cliff.**
   - The camera keeps the centipede in view beside a trunk and facing it, never inside bark.

### Measured frame time on the S23

Fixed conditions:
- the device;
- Chrome's version;
- resolution and DPR;
- seed, route and settings;
- a warm-up before measuring.

What is reported: median and 95th-percentile frame time, draw calls and triangles. These scenes are
measured:
- open floor (the baseline);
- a close-up of a trunk's foot (revision 1's root close-up);
- several trees in view;
- a chunk crossing beside a tree.

The pass mark is set before building:
- 95th percentile at or under 33.3 ms;
- median no more than 10% over the published build's on the open-floor route.

## Stage one, decided (revision 3, before any check is built)

### Sourced dimensions, tested against these ranges

Converted at 1 unit = 0.75 cm. Girth is read from the delivered trunk mesh as a tape reads it: the
perimeter of the convex hull of its cross-section up to 1.5 m (200 units) above the ground at the
trunk's foot, where the Ancient Tree Inventory records "narrowest girth at or below 1.5m". Since
revision 4 only the ancient-oak girth row was a test value (the scale target); the height rows and
the sycamore rows described the procedural species and are kept for the record. Since revision 5
none of these rows is a test value: the test reads the narrowest girth at or below 1.5 m, every
unit of height from 1 unit over the foot, and checks its across (girth over pi) against the
operator's 25 to 40 unit sapling range.

| Thing | Published | Units | Source, captured 2026-11-28 |
|---|---|---|---|
| English oak height | 20 to 40 m | 2667 to 5333 | RHS plant 14294: "a mature height of between 20 to 40m in height" |
| Ancient oak girth | over 6 m, up to 10 m plus | diameter 255 to 424 | Ancient Tree Inventory, species guide Oak: "Most chronologically ancient oak are greater than 6m in girth"; "Up to 10m plus in girth" |
| Sycamore height | over 12 m, to 35 m | 1600 to 4667 | RHS plant 269: "Max Height Higher than 12 metres"; Trees and Shrubs Online, Acer pseudoplatanus: "A deciduous tree to 35 m or more in the wild" |
| Very large sycamore girth | 470 cm to 7 m | diameter 199 to 297 | OpenLearn, Neighbourhood nature 2.1, Table 1: "470 cm Lime species, sycamore, ..."; Ancient Tree Inventory blog 2020-11-06: a sycamore at Widecombe "has a girth of seven metres" |

### Revision 4: what the scan sets, and what is still chosen

The scan replaces the chosen trunk and root values in the table below (girth, flare, roots, their
heights, widths and lengths, furrows and twist): those are now whatever the real tree's mesh is, read
back from it. What stays chosen:

| Parameter | Value | Why |
|---|---|---|
| Units | the mesh's metres at 1 unit = 0.75 cm | the game's scale |
| Scale over the scan's own size | 0.45 to 0.55, drawn per tree (revision 5; 3.9 to 4.4 before it) | sapling trunk 25 to 40 units across, as the operator chose ("also the sapling size is the best size for the trees") |
| Turn | any, drawn per tree | two scans, sixteen trees |
| Which scan | alternating by cell | "mized" |
| Soil line | 0.05 m (Island Tree 01), 0.06 m (02) above the scan's cut | measured below |
| Contact cap | 0.075 m above the soil line, 4.5 to 5.5 units | mesh above it is never floor; its cells are walls |
| Contact grid, margin, triangle hash | GRID_RES 0.01 m (0.60 to 0.73 units), GRID_MARGIN 0.50 m (30 to 37 units), HASH_CELL 0.02 m (1.2 to 1.5 units), WOOD_REACH 0.10 m (6.0 to 7.3 units) | keeps wall queries past crossing (20) and start clearance (25), woodReach past feeler reach (4.93), and fine 2 cm hash cells fast while climbing (revision 6) |
| Grid | 500 units, sixteen trees, jitter 70 | sapling footprints are 19 to 30 units; keeps one or two trees in view and open floor beyond LOAD_MARGIN |
| Start tree | its foot on the start's heading, as near as keeps every bark cell 25 units from the starting body | in view from the first frame |
| Bark haze | exp2, density 0.00706 (derived from LOAD_MARGIN): a tree 98% hidden at 280 units | measured below |
| Close-up bark | Poly Haven Bark Brown 02 (CC0, Rob Tuytel), 2k, its 1 m patch drawn as 1 m (133 units), triplanar | adds close-up bark grain at centipede scale |
| Close-up bark's mean linear luminance | 0.10872 | measured over its 2048 by 2048 colour map |
| Soil creep up the bark | 4 units where the close-up bark is at its mean, 2 to 6 with its grain | "cleanly blenx sith rhe dirt" |
| Bark kept under the soil line | 0.01 m, 0.60 to 0.73 units (cut floor twice that) | the soil under all sixteen trunks rises and falls at most 0.42 units |
| Tree load margin, far plane | 280 units from the footprint; far plane 400 (load margin plus the 120 unload slack) | measured below |

**The haze.** The scene's haze (FOG_DENSITY 0.012, exponential squared) hides the edge of the ground
drawn round the centipede, and under it a trunk 120 units away was 87% haze colour: the pale wall
the operator called white. Bark has its own density instead, chosen so a tree is 98% hidden at the
load margin, where it is built, so it comes out of the haze and never appears. The far plane moves
from 160 to 480, the farthest a tree is kept, where bark is 99.9% hidden; perspective depth precision
is set by the near plane (0.03), so this costs it next to nothing.

**The soil line.** Each scan ends at a cut where its ground was removed, and the island's sand and
rock are baked into its texture there: the mean luminance of the diffuse texels under its vertices,
by 1 cm band, is 115 to 120 through the bottom 3 cm of Island Tree 01 and 100 to 106 through the
bottom 5 cm of Island Tree 02, against the trunks' means of 83 and 80, and falls to within 6 of them
by 5 and 6 cm. At 4x that is a pale ledge some 45 units tall round every trunk. Each scan stands in
the soil to that line instead, its mesh lowered by it and its wholly buried triangles left out
(standInSoil), and the drawing and every contact query read that one mesh.

**Close-up bark and the soil.** On 2026-11-28 the operator asked: "are we abke to imorove ajy of
this? the trees? and make them kind lije cleanly blenx sith rhe dirt? and add more twxture, nornals
to the tree?" The scan's one texture is stretched over a trunk about 4x its size, so the bark's
shader (src/bark-shader.ts) lays a tiling bark photograph over it at the photograph's own size,
projected along the three axes and blended by facing: its luminance over its mean scales the scan's
colour, keeping the scan's hue, and its normals are blended over the scan's (the whiteout blend).
Mipmaps take both to the scan's own at a distance, so nothing fades or pops. The bark's foot takes
the soil's own colour (src/soil.ts, shared with the ground) up to the soil creep, its edge broken by
the grain.

**The contact grid's floor.** A contact cell is floor only if it is soil or walkable bark: bark above
the cap, steeper than S_MAX (the steepest rise along x and z together), or standing up inside the cell
(an edge through it more than S_MAX times half its diagonal above its centre) is wall, and so is every cell no foot can reach from the open soil over
cells that are not walls (the trunk's hollow, and ledges ringed by steep bark). A foot, a body, a
feeler and a butterfly read the floor grid, in which a wall is no floor, so the soil beside a trunk
is never raised to the wall's top; the nearest-wall query is signed, negative inside a wall with its
normal toward the nearest free cell, so whatever is pushed off walls is pushed out of them.

Measured from the trunk meshes as convex-hull perimeters of their cross-sections: below the fork,
Island Tree 01's girth is 1.58 to 1.82 m and Island Tree 02's is 1.42 to 1.82 m. At the scale drawn,
the girth 1.5 m (200 units) above the foot is therefore 6.2 to 8.0 m. The test checks the delivered
mesh against the Ancient Tree Inventory's "greater than 6m" range cited above.

Two facts are measured from the converted scan before any traversal work, since they decide whether
A2 can be met as written:
- the share of the buttress flare's surface at or under S_MAX, where feet can land; and
- whether three distinct flares each carry a ramp the centipede can walk onto.

If the real tree's flares are too steep to walk anywhere, that is reported on the task with the
numbers before the root-landing minimums are relied on. Both are answered in Traversal (revision 4).

### Chosen art parameters before revision 4 (the procedural tree), kept for the record

Each is a choice, named as one in its test, never botanical truth.

| Parameter | Oak | Sycamore |
|---|---|---|
| Girth drawn from | 6.5 to 8.0 m | 5.0 to 6.5 m |
| Height drawn from | 24 to 32 m | 20 to 30 m |
| Flare: ground radius over chest radius | 1.3, fading over 60 units of height | 1.2, fading over 50 |
| Buttress roots per tree | 7 to 9 | 6 to 8 |
| Root height where it leaves the bark | 40 to 80 units | 40 to 80 units |
| Root height decay length | 40 to 70 units | 40 to 70 units |
| Root half-width at the bark, at the tip | 16 to 26, 10 units | 16 to 26, 10 units |
| Root length beyond the bark | 180 to 320 units | 180 to 320 units |
| Bark furrow (oak) or plate (sycamore) depth | 3 to 7 units | 1.5 to 3 units |
| Furrows in geometry up to | 96 units, a normal map above | the same |
| Furrow twist | 0.15 to 0.3 turns per 1000 units | 0.05 to 0.15 |
| Major limbs, forking at a share of height | 4 to 6, at 0.14 to 0.2 | 3 to 5, at 0.2 to 0.28 |

### Placement (revision 5)

Trees stand on a 500-unit grid, one in every cell (sixteen in the world), each jittered up to 70
units from its cell's middle. The cell round the start holds its tree straight ahead of the start,
as near as keeps every cell of its bark 25 units from the starting body, which runs from 1 unit
ahead of the head back to 12 behind it (start.ts): so its trunk stands in view from the first
frame. Every other tree's whole footprint keeps that far off, or the world is refused
(TREE_START_BLOCKED).

### Traversal (revision 4: the scanned trunks)

Measured from the delivered contact grids once each scan's baked ground is buried: Island Tree 01
has 35 walkable bark cells (at or under S_MAX, within the contact cap) of 74,083, one patch of 44
units square; Island Tree 02 has none. These trunks are steep from the soil up and have no
buttress roots to cross, so the root-landing sweep below cannot be met and is replaced. (Post
e17a5a4e on the task measured 0.8% and 0.1%, with a 592-unit patch: two defects in the grid made
that, since fixed with tests. Bark standing upright covers no cell centre in plan, so it was left
out of the grid, and a slope was read along each axis apart, so bark running diagonally passed at up
to 1.41 S_MAX. A cell is now a wall where bark inside it rises more than S_MAX allows across half its
diagonal, and a slope is the steepest rise along x and along z together.)
- The centipede walks the soil round each trunk; its bark is a wall the head keeps WALL_CLEARANCE
  outside, as below. Walking up the bark is stage two's.
- The path sweep goes past trees with at least 400 units of head travel and at least 300 simulated
  frames at the fixed 60 Hz test step (5 seconds) with at least one planted foot within 2 units of
  bark, each frame counted once however many feet are beside it, beside at least 3 distinct trees or
  trunk sides 90 degrees apart round one tree, so a sweep that keeps away from bark cannot pass.
- The contact tolerance stays 0.02 units inside the delivered bark mesh, read by the mesh oracle.

What follows (to the sweep's minimums) was written for the procedural roots and is kept for the
record; S_MAX, the wall clearance and the tolerance still hold.

- The steepest root slope the gait stands on, S_MAX, is measured before roots are shaped: walks
  across uniform slopes, the steepest with legInSurface, stretchOver and bellyClip all 0, less a
  margin. Measured 2026-11-28 (tests/browser/root-slope.test.ts) at full walk: 0.55 and below cross
  cleanly, 0.6 forces one step, legs first go into the ground at 1.6. S_MAX stays 0.36 (20 degrees),
  about two-thirds of the steepest clean slope, and the test holds 0.36 and 0.54 clean walking and
  dashing.
- A root's cross-section is a smooth hump, height h(s) times (1 - t^2)^2 across its half-width, read
  at the nearest point of its centreline. Where its steepest flank exceeds S_MAX it is a steep face;
  past that point toward the tip it is a ramp, crossed by walking. A root runs straight out from
  inside the trunk to the bark, which it leaves at s 0, and its centreline ends exactly at its tip.
- The trunk's axis stands on the tree's foot, leaning and wandering from nothing there, so roots laid
  out round the foot meet the bark where they were measured to.
- The trunk's ground footprint (its ridges at the soil) and every steep face up to its end, capped
  round there, are walls. The head keeps WALL_CLEARANCE outside them: the widest segment plus the
  longest leg fully stretched (LEG_SPAN, 2.755) and 0.05 more, so no leg reaches bark and no foot
  need be slid off a wall. This replaces the 0.66 and 0.035 a boulder uses: measured, a knee
  otherwise reached into the trunk.
- A boulder or stem keeps the head a way between it and a wall, as between two boulders. A chunk a
  tree partly covers holds its free share of boulders, stems and stones, so its free floor is no more
  crowded than open floor (measured before: 7.12 boulders per free chunk against 4.02).
- Contact tolerance: no leg or body point more than 0.02 units (0.15 mm) inside the delivered bark
  mesh.
- The path sweep must make at least 300 planted-foot landings on root bark, on at least 3 distinct
  roots, with at least 400 units of head travel in all.

### Mesh and draw budgets

- Parts (revision 4, the scanned trunk): below 96 units in 8 sectors round the foot; above in 4
  sectors by bands of 500 units by rings of 800 units outward, so a limb is cut along its length.
  The world's four trees cut into 22 to 29 parts each (the revision 3 split cut them into 177 to
  269, of 65 to 98 triangles each), so two trees in full view stay inside the 60 draw calls below
  before any is culled. A part keeps the scan's own normals and texture coordinates, so seams light
  and texture the same.
- Resident: at most 250,000 vertices per tree.
- Submitted: from any point on the fixed routes, at most 60 tree draw calls and 250,000 tree
  triangles per frame.
- There is no distance level of detail: furrow geometry is set by height band, so there is no
  detail transition to pop.

### Fixed routes for screenshots and the S23

A route is a named start (place, heading, camera) the page takes from its address, the autopilot
then walking it: open floor, far from any tree; a close-up of a trunk's foot; between the two nearest trees; and
a chunk crossing beside a tree. The published build, which has no routes, is measured on its default
start, the open floor of its world.

Chosen in the world of WORLD_SEED with the scanned trees (src/routes.ts, `?route=<name>`; an unknown
name is refused). The procedural build's `roots` route is now `foot`, since the scans have no roots:
a close-up of a trunk's foot, the bark filling the view, which is also the bark shader's costliest
view:

| Route | Head (x, z), heading | Why there |
|---|---|---|
| open | (240, -250), 0 | the point of a 10-unit grid farthest outside every trunk's footprint, 356 units clear (beyond LOAD_MARGIN 280) |
| foot | (5.7, 71.6), -2.952 | facing the start tree's bark from 5 units off it |
| between | (740.6, 911.2), 0.085 | on the perpendicular bisector of the two nearest trees (380 units apart), 60 off their line, heading for it, both inside the load margin |
| crossing | (36.2, 50), 3.22 | on the chunk edge z = 50, the tenth between x 20 and 60 nearest 20 off the start tree's bark, heading along the bark toward -z, so it walks beside it across chunk edges |

## Stage two: climbing, upside down included (board task 389b1076, refiled from 85ccf7b7)

Stage two also ships the scans' branch meshes, which stage one leaves out: a crown at this scale is
wider than the 2000-unit world, so how it is placed, cut and culled is stage two's to settle. The
operator asked on 389b1076 that any reachable part of the bark be climbable, not only its foot.

Today "up" is world +Y everywhere, and much of the motion is x/z only:
- **Body.** src/body.ts rides the ground's height. src/trail.ts stores the head's path as x/z points
  (Point2), measures arc length horizontally, and takes y from BodyGround.body(x, z).
- **Gait.** src/gait.ts sets feet at surface height plus a whisker. src/centipede.ts advances x/z
  and throttles the gait's phase by horizontal head travel.
- **Legs.** src/leg-pose.ts bends knees in the leg's upright plane.
- **Steering.** src/steering.ts decides "wedged" from x/z movement.
- **Input.** src/input.ts worldWish returns an x/z heading from the camera's azimuth, which
  Game.readControls hands to Steering.
- **Camera.** src/camera.ts follows from above and behind.
- **Diagnostics.** src/measure.ts measures planted-foot height and legInSurface against
  StoneField.surface(x, z). minBodyRock is a radial x/z footprint test. Body.under is a height
  comparison plus a radial rockTopAt.

Climbing extends each of these owners in place, with no climbing engine beside them:
- **Path.** The trail stores 3D points and the surface identity under each, measures arc length
  along the surface, and poses the body from the surface frame.
- **Gait.** Progress and phase use travel along the surface. A vertical ascent with near-constant
  x/z still advances.
- **Feet and legs.** Feet are placed by the surface query: point, normal and identity. Knees bend
  away from the local surface.
- **Steering.** Steering works in the surface's tangent plane, and "wedged" means no travel along
  the surface. Steering enters a climb on purpose rather than always avoiding the trunk.
- **Input.** Joystick and keys map to a camera-relative tangent direction, continuous when the
  camera looks along the normal, under one control-to-motion contract.
- **Camera.** The camera follows in the surface frame and stays usable fully inverted.
- **Diagnostics.** The measures move onto the same surface query as motion, so the zero counters
  mean something on vertical and inverted bark.

The route: from the floor up the trunk, onto a branch, round its side and along its underside fully
inverted, then back and down. It includes:
- the concave edge where the floor meets the trunk;
- the convex edge over a limb's top;
- times when the front is climbing while the rear feet are still on the floor.

### The inverted walk, as delivered (2026-12-06)

- **The camera under a limb.** With the body upside down, the elevation the player chose above it
  put the camera 0.67 units from the body, inside the limb. The arm's elevation now swings to the
  other side of the level as the followed surface's way out turns from world y -0.2 to -0.7
  (elevationShare), and sinks further toward straight below at ORBIT_CLEAR_RATE while the limb
  still shortens the arm under ORBIT_CLEAR_SHARE of its distance; the sink holds while the body
  hangs, pauses while the player drags, and eases out off the limb. Near the soil the swung camera
  is held above the ground. The smoothed way out turns along the great circle to its goal
  (turnToward, board task 49ea142d), so it also follows a body set straight from the floor to an
  underside.
- **The test.** tests/browser/inverted-limb.test.ts drives a real Game by the stick alone along
  tests/browser/inverted-route.ts, a route planned over the start tree's delivered mesh: up the
  trunk, onto a limb, round its side, along its underside to its far end, and back onto the stem
  below the limb's bough. The plain descent from there is climb-controls.test.ts's.
- **Measured** in Chromium, out and back: fully inverted 1.88 s and 1.73 s on end while the head
  travels 27.7 and 25.7 units along the limb; 20 and 18 swings of the slowest leg; never fewer than
  11 feet planted, at least 5 of them on bark facing more than 0.5 down and none on bark facing up
  (highest contact normal y -0.32); no planted foot moved; no leg in the bark, belly through it or
  leg past its reach; the camera never in the wood, never nearer than 18.7 units while inverted,
  its sight line clear.

## Revision 11: calm climbing camera with occlusion cut-out, fog-free sky, flat leaves removed (board task 5e85ed20)

Following operator live playtesting on `centipede.austinwagner.org`:
- **Flat procedural leaves removed:** The flat 10-triangle procedural blades from `2fa1ca90` were
  removed (`src/tree-leaves.ts`, `SurfaceKind.Leaf`) so trees remain clean photogrammetry bark with
  no flat leaf snags. Any future canopy foliage should use real curved foliage meshes rather than
  flat procedural cards.
- **Fog removed:** Exponential scene fog (`FogExp2`) in `src/world.ts` and bark haze in
  `src/bark-shader.ts` were removed (`scene.fog = null`) so trees, boulders, and the daylight skybox
  render crisp without haze washout.
- **Calm orbit camera + Bayer-dithered occlusion cut-out (`src/camera.ts`, `src/occlusion.ts`):**
  Removed the aggressive climbing camera collision reactions (sightline arm-yank, auto-azimuth whip,
  and under-limb dip) that caused camera jitter around twisted branches. `OrbitCam` now keeps the
  player's azimuth and full zoom distance steady whenever the camera eye itself is in open air, only
  stepping inward via `eyeClearDistance` if the eye lands inside solid bark or rock. Intervening
  tree bark (`src/bark-shader.ts`) and boulders (`src/boulders.ts`) strictly between the camera and
  the centipede (stopping `CUTOUT_STOP_SHORT = 0.45` units ahead of the centipede so footing stays
  solid) are smoothly opened by a branchless 4x4 Bayer ordered dither cut-out (`CUTOUT_RADIUS = 3.2`)
  updated each rendered frame in `World.place` (`tests/occlusion.test.ts`,
  `tests/browser/occlusion-cutout.test.ts`).
- **Live-playtest stability fixes (`src/antenna-sensing.ts`, `src/feeler-bark.ts`, `src/feelers.ts`,
  `src/gait.ts`):**
  - Guarded `AntennalSensing.probe` against casting when an antenna socket sits inside bark
    (`!body.ground.inside(this.point, 0)`), preventing `SURFACE_CAST_INSIDE` crashes.
  - Added a full-sphere + world-up fallback in `turnFromBark` (`src/feeler-bark.ts`) when an
    overhanging boulder/root near the soil or a concave bark fork blocks the closest face's 5-direction
    outward cone, and released head/tail sockets against bark (`meets.bark(p, meets.gap(0))`) before
    laying article 0 (`src/feelers.ts`), preventing `FEELER_BARK_BASE_NOT_CLEAR` crashes.
  - Raised `Gait.placeSwingArc`'s steep-bark ankle-clearance lift cap from 4 to 8 steps with a
    segment-stance (`SurfaceKind.Soil`) swing-frame fallback if an overhanging branch keeps a
    future-landing-tilted ankle inside bark (`tests/gait-swing-bark.test.ts`).

### Revision 12: strictly gravity-relative slow-tracking camera and solid models (`eea0ced1`)

Per live operator feedback on 2026-12-08:
- **Strictly gravity-relative orbit camera (`src/camera.ts`):** Removed all dependence on the surface
  normal under the centipede (`CLIMB_FOLLOW_RATE` auto-azimuth swinging, `elevationShare` under-limb
  elevation flips, `turnToward`/`smoothUp` normal tracking, and normal-directed target/eye pushes).
  `OrbitCam.update(dt, goal)` keeps player-chosen `az` and `el` strictly fixed relative to world
  gravity `(0, 1, 0)` while slowly tracking the centipede's center via exponential wall-time ease
  (`FOLLOW_RATE = 1.8`), stepping inward or lifting along world `+y` only when the camera eye itself
  lands inside solid bark or rock.
- **Solid bark and boulders:** Removed `src/occlusion.ts` and its Bayer dithered occlusion cut-out
  shader hooks from `src/bark-shader.ts`, `src/tree-bark.ts`, `src/boulders.ts`, and `src/world.ts`
  so trees and boulders render completely solid.

### Revision 13: top-of-tree stability, leg clips, and climb crashes (`09f3181a`)

Per live operator feedback and phone telemetry (`portal_telemetry` rows `27449` and `27451`) on 2026-12-08, verified across a 4-species × 4-angle (16-climb, 22,400-frame) headless sweep:
- **Shared-edge float64 tie-break (`src/bark-nearest.ts`, `tests/browser/bark-oracle.ts`):** Added
  `HASH_TIE = 1e-12` (`1e-10` in the oracle) so grazing back-faces folded along a shared edge cannot
  win by 1–2 float64 ULPs over a perpendicular front-face and poison `signedBalls` with negative open-air
  gaps (fixes `quiver_tree_01` `SURFACE_CAST_INSIDE` crash in `Body.keepOut`).
- **Multi-pass feeler bark relaxation (`src/feeler-bark.ts`):** `restOnBark` now relaxes up to 6
  passes instead of 1 so sockets and joints in concave two-face branch crotches clear every adjacent
  face (fixes `island_tree_02` `FEELER_BARK_BASE_NOT_CLEAR` crash).
- **Skinny upper-twig side-grip (`src/body.ts`, `src/gait.ts`):** Added `Body.wrap` and inward
  side/underside casting in `Gait.spotAt` (after spreads `[1, 0.4, 0.15]`) so legs grip narrow crown
  twigs instead of stalling at zero planted feet (`island_tree_03` `lowPl: 0 -> 5`, `maxZero: 92 -> 0`).
- **Overhanging trunk-flare leg clearance (`src/body.ts`, `src/gait.ts`):** Extended `Body.keepOut`
  and `Gait.placeSwingArc` to run beside bark even when `up.y === 1`, guarded `keepOut` against
  inside-bark segment origins, and restored pre-lift foot position before tucking toward `_swingHip`
  when overhanging bark blocks upward lifts (`island_tree_03` swinging `legInSurface: 13 -> 0`).
- **Same-side twig self-avoidance (`src/steering.ts`):** Filtered out trailing body segments wrapped
  around the far side of a thin twig (`alongN < 0` / `q.y < 0`) in `playerTurn` and `offBodyOnBark`.

### Revision 14: body-relative forward, left/right, and slow reverse controls (`308ab878`)

Per live operator feedback on 2026-12-08 ("joystick up is forward, left is left, right is right, and down is backwards slowly"):
- **Body-relative drive mapping (`src/input.ts`, `src/game.ts`, `src/camera.ts`):** Replaced
  camera-relative `cameraWish`/`wishAlong` with `bodyDrive(push)` (`REVERSE_CONE = 0.35`, ~20°
  downward tolerance so pure left/right thumb pushes never flicker into reverse) outputting signed
  `throttle` and body-relative `steer` (`+1` left, `-1` right), independent of camera orbit azimuth.
- **Body-relative steering & slow reverse (`src/steering.ts`):** Added `STEER_RATE = 1.6` rad/s,
  `REVERSE_SPEED = 1.45` (~38% of forward walk), `REVERSE_TURN_RATE = 0.8` rad/s, signed speed
  easing with smooth zero-crossing (`Steering.dir: 1 | -1`), `reverseTurnRate()`, and
  `constrainTail()` (keeping floor reverse tail extensions clear of boulders and the front body
  segments). Removed floor `avoidWall` from `playerTurn` so holding straight forward climbs trunks
  cleanly while the autopilot still steers around walls.
- **Physical trail retreat & reverse gait (`src/trail.ts`, `src/gait.ts`, `src/centipede.ts`):**
  Added `Trail.retreat(dist, turn, constrainTail)` which trims stale history past `TAIL_MARGIN = 2.4`
  behind the last segment, extends the tail along the surface with steering/obstacle checks, and walks
  the head backward along the existing trail across soil, boulders, vertical trunks, and branches.
  Updated `Gait` (`spotAt` and `hipAhead`) to accept `dir: 1 | -1` so feet reach behind neutral and
  pull backward cleanly during slow reverse without sliding, knotting, or leg clips.

### Revision 15: standing-still idle rests and subtle antenna grooming (`d0138655`)

Per live operator feedback on 2026-12-08 ("should have standing still as part of its idle animation and not just run all the time and also do a little bit of cleaning itself, feeling itself with its antenna on its legs and stuff, a little"):
- **Calm standing-still idle rests (`src/steering.ts`):** Lengthened autopilot `Pace.Pause` spells from
  `1.2–3.4` own seconds (`0.3–0.85` s wall time at `TEMPO = 4`) to `8–20` own seconds (`2.0–5.0` s wall
  time) and raised the pause-vs-dash share from `0.6` to `0.7` so an idle centipede regularly pauses
  and rests calmly rather than running continuously.
- **Subtle single-antenna front-leg grooming (`src/antenna-sensing.ts`):** Added `ProbeKind.Groom`
  with alternating periodic grooming bouts (`GROOM_DELAY = 1.8` s, `GROOM_DURATION = 2.2` s,
  `GROOM_GAP = 3.2` s) when calmly stationary and no rock/bark/butterfly probe is active. One antenna
  at a time slowly arcs back (`0.72 * sin(pi * u)` envelope, `0.55/s` weight rate) to brush along its
  front legs beside `body.seg(1..2)` while staying clear of solid ground/bark and preserving all
  idle feeler speed and clearance bounds.

### Revision 16: restore camera-relative directional joystick controls (`afd345aa`)

Per live operator playtest feedback on 2026-12-08 ("also the controls suck sorry we need to go back to how the joystick was before"):
- **Reverted Revision 14 body-relative steering and slow reverse:** Restored `cameraWish` camera-relative directional steering across `src/input.ts`, `src/camera.ts`, `src/steering.ts`, `src/trail.ts`, `src/gait.ts`, `src/centipede.ts`, and `src/game.ts`, along with the camera-relative steering, input, climb, and browser test suites.
- **Preserved Revisions 13 & 15:** Kept all Revision 13 top-of-tree stability and leg-clip fixes, Revision 15 calm standing-still idle rests (`Pace.Pause` 8–20 own s, 0.7 share) and subtle single-antenna front-leg grooming (`ProbeKind.Groom`), no-bail Vitest, and the diagnostic `probe` / `probe-fleet` targets.

### Revision 17: eliminate walking-leg reswing jitter, tarsus tip spikes, hip-tuck folds, and knee flips (`f85fd63e`)

Per live operator playtesting on 2026-12-08 ("im noticing some legs rhat are glitched why ??"):
- **Calm missed-foothold hold (`src/gait.ts`):** Tracked missed-foothold reswings in `Gait.reswings` with a calm probe floor (`RESWING_MIN_TIME = 3` own s instead of `MIN_SWING_TIME = 0.22`) and held unstandable swinging feet steadily aloft (`0.15 * t` ease, steady hover rise) until a standable foothold appears, eliminating ~30+/s stopped leg vibration while preserving bit-for-bit `swing-defer` parity.
- **Physical tarsus whip tip caps (`src/skeleton.ts`):** Lifted distal whip points (`t3`, `t4`) along the foot's surface stance (`footUp`) and clamped `foot -> t3` and `t3 -> t4` to `0.85 * tip` (`clampSpan`), eliminating 3.8× vertical tip spikes beside boulders and trunks while keeping open-ground and pressed-foot drawing unchanged.
- **Unfolded swinging-foot fallback (`src/gait.ts`):** Treated `across(hip, foot, stand) < ankleInboard(i)` as cramped during swinging clearance, switching to segment stance (`SurfaceKind.Soil`) and enforcing `keepUnfolded(..., FOLD_LAND)` across fallback pulls so swinging ankles never cross the hip.
- **Temporally smooth rendered knees (`src/leg-pose.ts`, `src/skeleton.ts`):** Added `poseLegSmooth` (`MAX_KNEE_STEP = 0.22` rad/frame) using per-leg `Leg.bend` memory in `writeLegs` to rotate knees smoothly across steep `tan θ = 1/1.2` pole flips and obstacle edges while preserving exact bone lengths and zero `legInSurface`.

### Revision 18: tighter camera follow leash and further zoomed-out start (`a16dfda3`)

Per live operator playtesting on 2026-12-08 ("i wish the camera like followed slowly like if i go rightward the bug goes off screen. and the camera starts a bit too zoomed in... lets do the tighter follow leash further zoomed out. no auto turn yet"):
- **Zoomed-out framing (`src/camera.ts`):** Raised default `START.dist` from `36` to `52` and `MAX_DIST` from `72` to `96` so the centipede and clearing sit comfortably in frame from start.
- **Responsive follow + soft lag leash (`src/camera.ts`):** Raised `FOLLOW_RATE` from `1.8` to `5.5` and added `MAX_FOLLOW_LAG = 3.5` in `OrbitCam.update` so sideways walking and dashing never outrun the viewport while keeping azimuth strictly manual (no auto-turn).

### Revision 19: eliminate straight-run streaming and GC frame hitches (`d766aab8`)

Per live phone telemetry (`portal_telemetry` rows `27720`, `27722`, `27724`) on 2026-12-08 showing steady 4–9 ms frames punctuated by 36–56 ms GC/chunk hitches and a 374 ms mid-run texture upload spike:
- **Staggered 1-chunk/frame unloading and steady-state early-out (`src/chunks.ts`, `src/tree-field.ts`):** Unloads at most one out-of-range chunk or tree per frame instead of bursting 5 chunk disposals at a 25-unit crossing, skips redundant steady-state queue rebuilds when staying in the same chunk cell, and removes per-frame array spreads in `TreeField.update`.
- **Zero-allocation `Centipede.pressers()` (`src/centipede.ts`):** Writes segment, leg, and antenna pressers directly into the reusable `Vector4` uniform array instead of allocating ~50 temporary arrays per frame.
- **1-per-frame GPU bark texture pre-upload (`src/tree-bark.ts`, `src/world.ts`):** Queues decoded bark textures and calls `renderer.initTexture` for at most one texture per rendered frame in `world.place()`, pre-warming off-screen tree species' 2K maps so approaching a new tree mid-run never stalls `render()`.

### Revision 20: continuous dusk-to-night starlit cycle and selective HDR centipede glow (`f8009f86`)

Per operator ruling on 2026-12-08 ("dusk as day, not bright day, and then night", plus `slime`-inspired emissive glow highlights on the centipede's body and legs):
- **Dusk-to-night starlit cycle (`src/sky-cycle.ts`, `src/world.ts`):** Cycles smoothly over `CYCLE_SECONDS = 180` s from golden-violet dusk (warm low sunset horizon, twilight blue zenith, warm key light, no harsh midday) into starlit moonlit night (deep navy zenith, rising silver moon disc + halo, two-layer procedural twinkling starfield, cool readable moonlight) and back to dusk, updating directional light, hemisphere fill, background, and sky-dome uniforms in place with zero per-frame allocations.
- **Selective HDR bloom and bioluminescent highlights (`src/frame-pipeline.ts`, `src/model.ts`, `src/centipede.ts`, `src/game.ts`):** Routes `Game.render()` through `EffectComposer` (r160 `HalfFloatType` MSAA targets) + `UnrealBloomPass` (`threshold = 1.0`, `radius = 0.45`, `strength` ramping `0.22 -> 0.44`) + `OutputPass` (explicitly disposing `bloom.materialHighPassFilter` on teardown). Paints selective cyan-teal emissive masks over the tergites' cream bars, head spots, and femur/tibia rings plus glowing joints and warm amber tarsus/antenna/ultimate tips so the slate-blue cuticle stays authentic while markings softly gleam at dusk and bloom cleanly above 1.0 under starlight.

### Revision 21: eliminate cross-spine swing catapults, reswing acquisition snaps, and obstructed knee jumps (`bcabb3b2`)

Following a real-Chromium diagnostic sweep across straight dashes, sharp 180° turns, and climb turns (`1cc72ffe`, exposing `outDot` down to `-0.915` on inside-curve swings and `29.9°` obstructed knee snaps):
- **Lateral side-of-hip guard (`src/leg-pose.ts`, `src/gait.ts`):** Added `keepOnSideUnfolded()` keeping every swinging foot at least `ankleInboard(i)` outward on its leg's own lateral side of the hip before `keepUnfolded` runs (and after obstacle push-offs in overhang clearance), preventing `keepUnfolded` from catapulting inboard feet across the spine onto the opposite side.
- **Continuous reswing acquisition ramp (`src/gait.ts`):** Replaced the boolean `reswings` set with a `WeakMap<Swinging, number>` recording the exact phase `t0` when a holding reswing acquires a standable foothold, interpolating smoothly from `0.15 * t0` to `1` instead of jumping instantaneously onto `swingAlong(t)`.
- **Intermediate obstructed knee step (`src/leg-pose.ts`):** Extended `poseLegSmooth` to try `1.6 * MAX_KNEE_STEP` (`20.2°`) after `±MAX_KNEE_STEP` and hold-prior before falling back to the raw pose, holding single-frame knee rotation `<= 25°` across dashes, sharp turns, and climbs.

## Stage three: leaves that yield under the centipede (deferred pending curved foliage meshes)

Stage three ships the scans' leaf meshes, hung from stage two's branches. Leaves attached to the branches bend and droop a little at their stem under the centipede's
position and weight, settle while it stays, and spring back smoothly when it steps off. This is
game behaviour, not a claim about how far a real leaf deflects; the deflection target is set
modestly and stated.

The drawn, deformed leaf and the surface the feet stand on agree every frame. A planted foot rides
the leaf's deformation, neither hovering nor sliding through. A shader-only bend over static
contact does not meet this. Active leaf deformation is inside the S23 frame-time budget.

## Tests

The browser acceptance tests drive the real game in Chromium and are seen to fail before the fix.
The [Makefile](../../Makefile) owns required validation and its full coverage gate. Under the
operator's December 2 ruling, complete required validation must finish within five minutes;
targeted mutation is an optional diagnostic, outside the required check.

**Stage one:**
- The delivered girth is tested against the operator's sapling range (revision 5, 25 to 40 units
  across; the cited ancient-oak range before it). Chosen parameters are tested
  against their stated values and named as chosen.
- **The scan (revision 4):** the committed asset is the conversion of the download, byte for byte,
  the script rerun on the download giving the same digests. Each contact grid is checked against
  the scan mesh it came from by the mesh oracle, never by the grid itself.
- **The bark's look:** the screenshot set shows the scan's colour and the detail map, and a test
  reads the drawn bark's average colour at centipede height on the crossing route against the
  scan's own texture, so the haze cannot wash it pale unseen.
- **Culling** is attributed to the tree's own parts, from a camera beside the trunk: parts behind
  are not submitted while near bark is. The control run is the same scene with those parts'
  frustum culling off. A global draw-call drop is not enough, since every other object moves it too.
- **Contact** is checked against an oracle independent of production: distance to the delivered
  tree mesh, read back from the geometry.
  - A deliberately penetrating leg or body pose must fail it.
  - A foot genuinely on the soil beside the bark must pass it.
  - The path sweep must make the stated frames beside bark, beside the stated trees or trunk sides,
    and travel the stated distance (Traversal, revision 4), so a route that keeps off the bark cannot
    pass.
- **The ground and gravel (board task cf298996):** the drawn ground keeps its 5/6-unit grid within 40
  units, covers the whole span with upward triangles, and stays within 0.04 units of terrainHeight
  where it is coarser; a chunk's gravel is submitted only within the fade of the camera, round the
  wrap too.
- **Integration:**
  - a tree across the world's wrap edge, and chunk reloads beside it;
  - no prop or butterfly inside bark;
  - the start clear of every tree's bark;
  - the camera not inside bark.
- **Frame time:** the S23 measurement above against its pass mark.

**Stage two:**
- **Ascent and descent:** a real-game run up and down a trunk with near-constant x/z. It checks:
  - travel along the surface is nonzero;
  - segment spacing is kept;
  - the gait phase continues;
  - no false wedge escape.
- **Mixed contacts:** front on the trunk, rear on the floor. It checks continuity, limb clearance
  against the mesh oracle, and foot sliding, in both directions.
- **Inverted travel:** a run along a branch underside, timed fully inverted, with planted contacts
  and valid legs.
- **Controls:** joystick and keyboard cases for climbing up, climbing down, orbiting the camera, and
  letting go so the autopilot takes over on the wall.
- **Floor suites:** every existing floor-walking suite passes unchanged.

**Stage three:**
- A foot's contact moves with the leaf from stem to tip.
- Stepping between branch and leaf, with some supports still and some moving.
- Resting on the leaf, stepping off and the leaf recovering, at varied frame rates.
- The drawn leaf and the contact surface agree every frame.
