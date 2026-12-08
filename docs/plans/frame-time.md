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
| 106f2db8 | closed 2026-12-06, its A2 met and its A1 part met (see "The check's time and the climbing tick") | exact cuts only, each answering as the full work answers: rock queries ended before their distances (bdce4dd), the stone bucket read last kept (7d5bc19), far rocks passed in one look (c3809ea), the wood asked once a leg (9186dbb), the floor worked once a leg and one question a point, `Body.underBy`, with `src/floor.ts` lifted from feelers.ts (ed0d13e), a posed leg judged once, `poseLegJudged` (72fce71); main at d62fe99, fleet job d068ceeb 251 s of 300 | the unseen swing arcs, below, for the rest of the climbing tick |
| fff7b690 | open, filed 2026-12-06 from 106f2db8 | nothing yet | skip the swing arcs nothing sees, to bring the climbing tick from 7.0 ms to the 6 ms 106f2db8 asked |
| 819fce0f | open | nothing yet | spread a chunk's build over frames, measured on an unloaded node and the S23 |
| 4dfb2793 | open | nothing yet | give Steering.constrain and Body.offRocks a direction for a point exactly at an obstacle's centre |

## The check's time and the climbing tick (board task 106f2db8)

Two criteria: `make check` within 270 s of its 300 s budget on a fleet node at the pushed tip, and
the climbing tick at most 6 ms on ziggurat over the stick-driven walk of
`tests/browser/inverted-route.ts` (1202 ticks), where it measured 8.02 ms at 5bb2ecc.

| tip (repo centipede) | fleet job, node lavender | `make check` |
|---|---|---|
| e5e9174 | 3c0da279 | 294 s |
| e155c06 | (the first two cuts) | 283 s |
| 27f1f0e | bcb76582 | 271 s |
| 31dc97c (seven commits on e6feeae, not pushed) | 738bc9a4 | 246 s |
| a5173cd (the same seven on 8b3724d) | c1c9f26b | 284 s |
| d62fe99 (main) | d068ceeb | 251 s |

The spread between 246 s and 284 s for the same seven commits is the node's own and the base's: that
284 s run's slowest files each ran a fifth slower than in the runs beside it.

The climbing tick, timed on ziggurat in headless Chromium by a scratch probe with a CPU profiler
attached (as the 8.02 ms was), three runs each, interleaved, at a load average of 2.4 to 5.0: the
5bb2ecc build 8.10, 8.08 and 8.24 ms; the build of d62fe99's source 7.01, 6.98 and 6.90 ms. So some
14 parts in 100 are cut of the 25 the criterion asks for, and the criterion is not met.

Every cut was held to ending three rehearsal walks bit for bit where the code before it ended them
(the floor walk idle and driven, and the climb), and to the plain answer by generated cases:
`tests/leg-inside.test.ts`, `tests/body.test.ts`, `tests/leg-judged.test.ts`, `tests/measure.test.ts`.
`tests/browser/frame-cost.test.ts` counts a leg's point as one query by whichever road it is asked,
its assertions as written.

### What is next: the swing arcs nothing sees

Where a climbing tick's time is at d62fe99 (shares of the tick): the gait's swing 36, of which the
target each step (`spotAt`, `landingShift`) is 12 and the arc that follows 24 (`stepClearance` 11,
the two `liftOver` 4, `keepOut` 3, the pose loop 5); the feelers 19; the world's chunk work 7;
`writeLegs` 6; `measure` 6; `writeBody` 6; the antennae's drawing 5; a planted leg's `standable` 4.

`Centipede.advance` lives a 1/60 s frame as four sub-steps (TEMPO 4, OWN_STEP 1/60), and `Gait.swing`
works a swinging foot's whole arc in each, though each writes `leg.foot` afresh from `leg.lift` and
the target. Nothing reads a swinging foot between sub-steps but the swing itself, in one place: a
swing that ends with no foothold starts the next from where the foot is (`leg.lift.copy(leg.foot)`).
`pressers`, `writeLegs` and `measure` read the feet after the last sub-step. So the arcs of the
first three sub-steps are unseen, some 15 parts in 100 of the tick, unless the next sub-step ends
that swing. What was worked out and must hold for the cut to be exact:

- The target cannot be skipped with the arc. `spotAt` writes `leg.contact` only where it finds a
  surface, so a step that finds none keeps the contact of the step before it, and a skipped step
  would break that chain.
- Whether the next sub-step ends a swing is not known when this one runs: the gait clock's advance
  depends on how far the body then moves. It is bounded at the top of the next `Centipede.step`,
  after `updateBehaviour` and before the trail turns: the clock advances by at most `freq * dt`, a
  leg's own share by at most 1.45 of that or `dt * (1 - D) / MIN_SWING_TIME`, and each of those is
  monotone in floating point. The trail and the body's poses still stand as the last sub-step left
  them there, so a foot left behind can be brought up exactly then (its target worked again by
  `spotAt`, which leaves the same contact, then its arc), for the legs whose swing could end.
- The last sub-step of a frame works every arc, so every foot is as now when the frame is drawn,
  wrapped or measured, and `Gait.update` called directly stays whole.

Smaller, after it: `writeLegs` poses each leg again that the last sub-step's `standable` or swing
posed from the same hip, foot and stance (some 2 parts in 100).

## The check's walks, cut by count (board task 86fd7e56)

By 2026-12-08 `make check` was back over its budget: on lavender it passed in 284 s at abe08671
and was stopped at 301 s with every test passing at 61b02f58 and cd453549 (fleet jobs 4e0418be,
b3230e5f, e3a757aa), 0 s stalled. Sedona ran the same suite in 229 s. Lavender is about 1.3 times
slower in every stage (node 40 s against 31, browser 110 against 90, walks 111 against 85): a GTX
1630 and an i7-11700K against an RTX 3070 Ti and an i7-12700H, not contention.

The walks stage was the 25 autopilot walks of `tests/browser/foothold-walks.ts`, 240 own seconds
each (3600 ticks at TEMPO 4, about 22 s of CPU each on a fleet node), added on 2026-11-27 and 28 and
spread over eight files on 2026-12-02 for parallelism without cutting their cost; each feature
since made a tick dearer. Measured at 697d78a on ziggurat, sampled every 2 own seconds:

- Every walk passed with room to spare: no leg in a surface, no stretch past reach, nothing
  non-finite, the nearest foot to rock 0.03493 to 0.03500, at most 1 forced step of the 4 allowed.
- The walks are not redundant. Begun a quarter second apart they part within their first minute,
  end up to 210 units apart and visit 2410 distinct unit cells between them, 96 to 109 each; a
  greedy cover needs all 25. 15, 43 and 71 percent of those cells are first reached by 60, 120 and
  180 own seconds.

So any cut gives up terrain in proportion to the time it saves. The cut is by count, keeping each
walk's full length: ground far from the start is reached only late, each walk stands 10 to 40 own
seconds before the autopilot takes over, and forced steps were found at 230 and 240 seconds. Kept
are the 13 starts with a finding: the eight d343145 put a fault on (2.9, 0, 0.5, 2.25, 2.75, 4.25,
4.75 and 5.25 s late), the four forcing a step at 697d78a (0.75, 1, 1.25 and 5.5) and the nearest
rock at 697d78a (0.25). Dropped: 1.5, 1.75, 2, 2.5, 3, 3.25, 3.5, 3.75, 4, 4.5, 5 and 5.75.

At 19287a0 lavender passed in 265 s (fleet job e51574a9), the walks summed 467 s against 695 s.
The walks stage is balanced (its largest file 38 s of the 467 over 7 workers), so its wall time
follows its sum. `make lint` then ran `tsc` and the typed `eslint` one after the other, each
building the same program; at 6258fcb they run side by side. Lavender passed twice at 6258fcb, in
243 s and 248 s with 0 s stalled (jobs 00e68bae, f5db9de8), sedona in 215 s (b0158747). The walks
summed 484 s and 496 s there, 29 to 30 percent under 695 s: the same walks vary about 4 percent from
run to run. The rest, a cheaper tick in every walk, is board task d8c2b570.

d8c2b570 profiled one walk on sedona: no exact hotspot was a tenth of it (mayHoldWood 8.9 percent
self, terrainHeight 7.9, the antennae's curl search 10.8 inclusive), and an exact summed-area table
for mayHoldWood's cell scan measured no gain against origin/main, the squares it scans being a few
cells. Offered shorter walks, fewer walks, more work on the tick, or stopping, the operator chose
fewer walks, so ec0d50af keeps only the eight starts d343145 caught a fault on, one to a file, and
drops 0.25, 0.75, 1, 1.25 and 5.5.

## Still to measure

- The remaining spikes: chunk building does one chunk's work in a single frame. Under load the probe
  saw single frames of up to 89 ms in `chunks.work`. The spikes need measuring on an unloaded machine
  and on the S23 before deciding how to spread that work.
