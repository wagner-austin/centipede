# A walking frame inside its budget

The operator, 2026-11-28: "im getting tons and tons of fframe drops wheneveri walk" (board task
a77014ca).

## Where a walking frame went

Measured on ziggurat in headless Chromium by a scratch probe: the player's centipede walked 1200
frames at 1/60 s with the stick held forward, timing each part of `Game.tick`.

| code | simulation a frame | foothold search | chunk work | frames over 16.7 ms |
|---|---|---|---|---|
| 4e05838, TEMPO 1 | 8.46 ms | 0.56 ms, 15.4 calls | 1.21 ms | |
| 47bda65 (main), TEMPO 3 | 17.81 ms | 7.08 ms, 46.2 calls | 2.87 ms | 737 of 1200 |
| this plan | 8.24 ms | 1.60 ms for the whole gait | 2.41 ms | |

The later runs were made with ziggurat at a load average over 20, so only side-by-side figures from
one run compare.

Two costs made the difference:

1. **The foothold search ran on every own step of every swinging leg.** Since 6d871a8 each candidate
   landing spot is judged with the leg posed from every hip position along the stance it would carry,
   0.1 apart, so one search is tens of leg poses. `Gait.swing` reran it on every own step, three a
   frame at TEMPO 3, though its answer only decides anything at touchdown. In between it only gives
   the arc somewhere to head for.
2. **The rock push-offs looped over every obstacle in the world**, about 226, for each of the
   ninety-odd feet and spots a frame moves. `Body.nearRocks`, the obstacles within 4.5 of the mid
   segment that the collision test already reads, holds every obstacle a foot can meet.

## The change

- A swing runs the full search on its first step and at touchdown. At touchdown, as before, the full
  judgement decides where the foot comes down. In between it aims at the spot of the shift its first
  search chose, moved on with the body. A swing whose first search found no foothold searches again
  on each step until one does.
- `Body.offRocks` and `Body.offRocksWithin` read `nearRocks`, and the `Body` constructor fills it, so
  the gait's opening placement sees the obstacles too.
- The flank tube's normals are worked each frame from its own grid of rings and points
  (`writeCoreNormals`), not by three's `computeVertexNormals` over all 3240 of its triangles, and its
  texture coordinates, which depend only on where each ring lies, are written once when the model is
  built. Timed on ziggurat, `writeBody` was 1.0 ms of a 3.8 ms `Centipede.update`, 0.54 ms of it in
  that normal pass.

## Timed against the 47bda65 path on one run

Review 43075c04 held that counting surface reads does not establish halved time, and asked for a case
timing the walk against a reference measured on the same run. `tests/browser/frame-time.timing.test.ts`
runs today's code down the 47bda65 path as that reference: every swinging leg's stored aim dropped
before each own step, so each step runs the full search; the push-offs over every obstacle in the
world; and three's normal pass on the tube each frame. Measured on ziggurat at load 11 to 14, median
frame of `Centipede.update`, now against that reference:

| code | pairs (now / 47bda65 path) |
|---|---|
| f4b1140's change alone | 0.50, 0.50, 0.46 (means; the tube's normal pass not yet in either) |
| with the tube's grid normals | 0.29, 0.55, 0.41, 0.40, 0.40 |

One pair in five caught a load spike, so the case takes the median of five pairs' ratios, after a
first pair that warms the compiler, and holds it at most a half. Restoring the every-step search by
hand puts it at 0.70. The world's chunk streaming is not part of `Centipede.update` and is 819fce0f.

The case ran under `vitest.timing.config.ts` (`make test-timing`, which `make check` ran before the
suite), with no coverage, and the mutation step left it out. StrykerJS rewrites each changed source
line in place with its mutant switches and coverage counters, and in fleet job beabade0's dry run at
c33b9e9 the same case, timed against that instrumented code, read 0.72 while the suite's own run
passed it.

**Removed under test claim 50549b92 (board task efb1203f).** The operator, 2026-11-28, on that task:
"idont gickibg do time baded tesitng". And the ratio stopped measuring the gait. Its reference is
today's code down the 47bda65 path, so any cost both paths share sits on both sides. Measured on the
candidate that brings the antennae's rope (a1a8232, board task efb1203f, not yet on main), their step
was about 1.0 ms of a 2.2 ms frame on both paths (Chromium's sampling profiler on sedona:
`stepFeelers` 30.1% of a walk's samples, `Centipede.update` 63.8%), and the ratio read 0.564 to
0.622. Taking that shared cost out of both sides only illustrates the confound. It does not show
that the gait's saving or the delivered frame time is unchanged. The case, its config and the
`test-timing` target went together. The gait's saving is held by the counts below, and frame time is measured on
the S23 as a reported figure, not a gate.

## What proves it

- `tests/browser/swing-aim.test.ts`: a swing keeps heading for its first step's spot after a stem
  makes that spot no foothold, and still lands where the full search puts it at touchdown. The first
  case fails at 47bda65, where the foot turns toward the new spot (off by 0.060).
- `tests/browser/frame-cost.test.ts`: the same walk reads the ground at most half as often a frame as
  the same walk down the 47bda65 path on the same run and world (`tests/browser/old-path.ts`), and ends with the same step counts as that walk, with no leg
  in the ground. On main's world at 47bda65 itself the walk made 6880.0 reads a frame and ended with 1
  forced step and 18 missed footholds; the case held those figures as written until fleet job 86fede96
  ran it on the trees branch's world (21f7017, board task d393dcda), where the walk ends with 4 forced
  steps and 6 missed footholds, so it now measures its reference beside it. With the every-step search
  and the all-obstacle push-offs restored by hand it fails at 6879.9 reads a frame against a bound of
  3440.0.

## Progress

| task | state | what landed | what is next |
|---|---|---|---|
| 5a5b2e32 | in progress (2026-12-06) | bark-first `Surface.nearest` (bounding soil cone by `min(reach, bark) * FIELD_CONE` so `Body.drop(..., Infinity)` high in trees skips `fieldNearest`: `island_tree_01` frame 396 dropped `234.9 -> 13.9 ms`, `Surface.nearest` `221.5 -> 1.0 ms` across 110 calls); elevated flat-bark 3D steering + `Body.findNearRocks` height filter; 0-planted bark rescue creep; opposed-normal `wishTurn` guard; live frame/phase/anomaly telemetry ring buffer (`src/telemetry.ts`) and "Stuck?" spawn-reset button | full fleet `make check`, push to `main`, live deploy |
| e92fc919 | landed on main at 712b8e5 (2026-12-06) | climbing tick optimization (`HASH_CELL = 0.02` decoupled from `WOOD_REACH = 0.10`, expanding-shell + macro-cube `barkNearest`, single-pass `barkSegmentClear`, slab-clipped `seamNearest` + early `slide`, 32-slot `signedBalls` with certified empty balls, `Body.liftOver` + `Surface.cast` `woodSignedLower` pruning): bundled V8 climb avg `23.45 -> 6.91 ms/f` (max `40.64 -> 13.55 ms`); headless Chromium `route=foot` climb median `27.6 -> 11.0 ms` (triangles `36,561 -> 4,039/tick`, `woodNearest` `4,427 -> 717/tick`); fleet job `a8f5413e` on `lavender` passed (2,730 + 71 tests, 100% coverage) | closed `done` |
| a77014ca | landed on main at ef82ad7 after review 43075c04 reopened it | f4b1140 (the aim and the near-rock push-offs) with the tests 25a2ca3, d14593e and fd2e240, on main at fd2e240; then 5adb00a (Gait.landingShift public), 4ee6c7b (the tube's grid normals), 06ad856 (frame-time, swing-search and core-tube cases), b2c11de and 69b7955 (the timing case under its own config), ccd822e (CORE_NEIGHBOURS) and ef82ad7; fleet job 4bdfe2bf passed make check at ef82ad7, 1492 tests and mutation 0 of 64 surviving | its audit |
| 819fce0f | open | nothing yet | spread a chunk's build over frames, measured on an unloaded node and the S23 |
| 4dfb2793 | open | nothing yet | give Steering.constrain and Body.offRocks a direction for a point exactly at an obstacle's centre |

## Still to measure

- The remaining spikes: chunk building does one chunk's work in a single frame. Under load the probe
  saw single frames of up to 89 ms in `chunks.work`. The spikes need measuring on an unloaded machine
  and on the S23 before deciding how to spread that work.
