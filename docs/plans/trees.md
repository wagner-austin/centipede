# Ancient trees at true scale

The operator, 2026-11-27: "ok can we make like a huge tree? or even some huge trees? like scale to
the houde cebtipede. or is that too much processing? like nice twisty maple or oak trees, ancient,
large branches, realistic. and tge centipede can walk up them."

He chose true scale over shrunk trees, and the trees first with climbing after. Asked by the Codex
reviewer, he added: "ok perfect and itll be able to go upside down? and also the leaves will hang a
little if the centipede is on the leaf?"

Before a Claude worker builds any part, a Codex session reviews and audits it.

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

The species are English oak (Quercus robur) and sycamore maple (Acer pseudoplatanus).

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
- **Camera far plane.** Read from src/camera.ts and stated in the task before LOD distances are set.

A trunk 200 units across is a curved bark cliff beside the centipede. The crown is out of sight from
the ground, but not once the centipede climbs toward the branches: climbing needs near detail up
there too, so "never seen" cannot mean "never built".

## One shape for drawing and for contact

Every query a foot, leg, body, antenna, butterfly or camera makes against a tree answers from one
authoritative tree shape. The meshes that are drawn are generated from that same shape. Contact
never uses a second, simplified copy that can drift from what is drawn.

- **Stage one (trees).** The query answers what today's height-based contract asks: surface height
  under a point, and whether a point is inside. It also answers a point's distance to bark, which
  the tests use as their oracle.
- **Stage two (climbing).** The query returns a local contact point, the surface normal and a stable
  surface identity (which root, trunk band or branch). The normal can point any way, downward
  included.

A scalar world-Y height cannot describe a vertical trunk or an undercut. So the stage-one contract is
a restricted view of the shape, never the shape itself.

## Stage one: the trees (board task, refiled from 0f95df09)

1. **Placement.**
   - Trees are wider than chunks, so they are placed at world level: a few per world, from
     WORLD_SEED on a coarse grid that wraps like everything else.
   - Each tree keeps a stable identity across the wrap and chunk reloads, with no duplicate and no
     vanishing contact.
   - Chunks place no boulder, stone, tuft or seedling inside any tree's extent, roots included.
     Butterflies spawn, rest and fly outside bark.
   - Clearance from the start (fromStart) is measured from the whole root extent, not the trunk
     centre.
2. **Shape.**
   - A seeded generator makes an oak or a sycamore maple: a twisting trunk and a flared base.
   - Buttress roots: their sides are steep faces, and each has a traversable ramp where it runs into
     the floor.
   - Large twisting branches fork from the trunk.
   - Furrows are in the geometry near the ground and in the normal map higher up.
3. **Traversal before climbing.**
   - Roots 40 to 80 units high are 10 to 20 body lengths. The centipede crosses them by their ramps
     and goes round their steep faces. The route rules are stated numerically: the steepest slope
     the gait stands on, and the clearance kept.
   - The trunk is an obstacle the head steers round, as boulders are (src/steering.ts), until
     climbing exists.
4. **Parts and culling.**
   - Near bark is split by height and around the circumference. Height bands alone would leave a
     mesh and bound about 200 units wide around each band.
   - Long roots and branches are split by length where their bounds would otherwise span the view.
   - The crown is one far shape.
   - Bark is one-sided (FrontSide, three.js's default back-face culling); only leaf cards are
     two-sided.
   - A draw-call and resident-geometry budget is set before building, since tiny parts cost too.
   - Seams between parts are continuous. Detail transitions are checked for popping at the real fog
     and far-plane settings.
   - Occlusion culling, which three.js lacks, is built only if the frame-time measurement shows it
     is needed.
5. **The camera at the bark cliff.**
   - The camera keeps the centipede in view beside a trunk and between roots, never inside bark.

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
- a root close-up;
- several trees in view;
- a chunk crossing beside a tree.

The pass mark is set before building:
- 95th percentile at or under 33.3 ms;
- median no more than 10% over the published build's on the open-floor route.

## Stage two: climbing, upside down included (board task, refiled from 85ccf7b7)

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
- the convex edge over a root;
- times when the front is climbing while the rear feet are still on the floor.

## Stage three: leaves that yield under the centipede (new board task)

Leaves attached to the branches bend and droop a little at their stem under the centipede's
position and weight, settle while it stays, and spring back smoothly when it steps off. This is
game behaviour, not a claim about how far a real leaf deflects; the deflection target is set
modestly and stated.

The drawn, deformed leaf and the surface the feet stand on agree every frame. A planted foot rides
the leaf's deformation, neither hovering nor sliding through. A shader-only bend over static
contact does not meet this. Active leaf deformation is inside the S23 frame-time budget.

## Tests

Every test drives the real game in Chromium. Each is seen to fail first, and mutation testing over
the changed source leaves no survivor.

**Stage one:**
- Sourced dimensions are tested against their cited ranges. Chosen parameters are tested against
  their stated values and named as chosen.
- **Culling** is attributed to the tree's own parts, from a camera beside the trunk: parts behind
  are not submitted while near bark is. The control run is the same scene with those parts'
  frustum culling off. A global draw-call drop is not enough, since every other object moves it too.
- **Contact** is checked against an oracle independent of production: distance to the delivered
  tree mesh, read back from the geometry.
  - A deliberately penetrating leg or body pose must fail it.
  - A foot genuinely on a root must pass it.
  - The path sweep must make a stated number of root contacts and travel a stated distance, so a
    route that avoids every root cannot pass.
- **Integration:**
  - a tree across the world's wrap edge, and chunk reloads beside it;
  - no prop or butterfly inside bark;
  - the start clear of every root;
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
