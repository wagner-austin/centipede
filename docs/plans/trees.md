# Ancient trees at true scale

The operator, 2026-11-27: "ok can we make like a huge tree? or even some huge trees? like scale to
the houde cebtipede. or is that too much processing? like nice twisty maple or oak trees, ancient,
large branches, realistic. and tge centipede can walk up them."

He then chose true scale over shrunk trees, and the trees first with climbing as a second task.
Before a Claude worker builds either, a Codex session reviews and audits this plan.

## Scale

The code labels its unit a metre, but the centipede sets the scale. The body is about 4 units
long: SPACING 0.27 times 15 segments, plus the head (src/dimensions.ts). An adult house centipede's
body is about 3 cm, so 1 unit is about 0.75 cm. Every figure below needs checking against a
published source before it becomes a test's expected value.

| Thing | Real | Units |
|---|---|---|
| Ancient oak, height | 25 m | about 3300 |
| Its trunk at chest height | 1.5 m across | about 200 |
| A buttress root where it leaves the trunk | 30 to 60 cm high | 40 to 80 |
| A fallen oak or maple leaf | 10 to 15 cm | 13 to 20 (3 to 5 bodies) |
| An acorn | 2 to 3 cm | 3 to 4 |
| Bark furrows | 2 to 5 cm deep | 3 to 7 |

The world is 2000 units across and wraps (src/terrain.ts). Chunks are 25 units and a 5 x 5 block is
drawn, which reaches about 50 units, where the fog (FOG_DENSITY 0.012) is thick (src/chunks.ts,
src/world.ts). So a trunk 200 units across is four times wider than the view's reach.

From the centipede the tree is:
- a curved cliff of furrowed bark;
- root ridges taller than its body, running out across the floor;
- leaf litter and acorns at its foot;
- a crown 3000 units up, never seen through the fog.

That is the realistic view for a real centipede at the foot of an oak, and it is also the cheap
one. Only the bark and roots within the view's reach need detail.

## What it takes to build

1. **Placement.**
   - A tree is wider than a chunk, so trees are placed at world level: a few per world, drawn from
     WORLD_SEED on a coarse grid that wraps like everything else.
   - None within a set distance of the start (fromStart), so the opening scene is unchanged.
   - Chunks leave out the boulders, stones and tufts that would fall inside a trunk or root.
2. **Shape.**
   - A seeded generator makes an oak or a maple: a twisting trunk, a flared base, buttress roots,
     and large twisting branches that fork from the trunk.
   - Bark furrows are in the geometry near the ground and in the normal map higher up.
3. **Parts and culling.**
   - Each tree is separate meshes: trunk bands by height, each root, each branch, and one far crown
     shape. That way three.js's per-object frustum culling skips what is out of view.
   - A single tree mesh is always partly in view and never skipped.
   - Bark is one-sided (FrontSide, three.js's default back-face culling). Only leaf cards are
     two-sided, as grass and wings already are.
   - Detail falls off with distance: near bands and roots at full detail, far ones coarse.
4. **Walking around and over.**
   - The trunk is an obstacle the head steers round, as boulders are (src/steering.ts).
   - Roots are ground the feet stand on: Body.under and the foothold rule (src/leg-pose.ts,
     src/gait.ts) must answer for a root as they do for a boulder's top.
   - The Obstacle interface (src/rocks.ts) is a radial height envelope around one centre. A root is
     long and thin, so either Obstacle grows to carry a root's shape, or roots become terrain
     height. That choice is the plan's first design decision, made with measurements, not here.
5. **Performance.**
   - Measured on the S23 with ?fps: the published build, then this one with a tree in view.
   - Occlusion culling, which three.js does not have, is built only if that measurement shows the
     trunk hiding enough drawn work to matter.

## Tests

- A browser test measures the delivered meshes against independently worked ranges: trunk
  diameter, root height and branch count, from published oak and maple dimensions.
- A browser test proves an off-screen part is not drawn: the renderer's draw calls with the camera
  facing away fall by that part's meshes.
- Property sweeps of autopilot paths past trees keep legInSurface 0, stretchOver 0 and nonFinite 0,
  with no body point inside bark.
- Each test is seen to fail first. Mutation testing over the changed source leaves no survivor.

## Climbing, the second task

Today "up" is world +Y everywhere:
- the body rides the ground's height (src/body.ts);
- feet are set at the surface height plus a whisker (src/gait.ts);
- knees bend toward UP (src/leg-pose.ts);
- the camera follows from above and behind (src/camera.ts).

Climbing a trunk means all of these take their up direction from the surface under them, from one
shared source. That includes the concave edge where the floor meets the trunk, the convex edge
over a root, and coming back down. It is a rewrite of the movement code with its own task, filed
waiting on this one.
