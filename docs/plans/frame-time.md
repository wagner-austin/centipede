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

## What proves it

- `tests/browser/swing-aim.test.ts`: a swing keeps heading for its first step's spot after a stem
  makes that spot no foothold, and still lands where the full search puts it at touchdown. The first
  case fails at 47bda65, where the foot turns toward the new spot (off by 0.060).
- `tests/browser/frame-cost.test.ts`: the same walk reads the ground at most half as often a frame as
  at 47bda65 (6880.0 then, 2628.7 now), and ends with the same step counts as at 47bda65. That is 1
  forced step, 18 missed footholds and no leg in the ground, so on that walk the feet land as before.

## Progress

| task | state | what landed | what is next |
|---|---|---|---|
| a77014ca | landed on main at fd2e240 | f4b1140 (the aim and the near-rock push-offs); the tests 25a2ca3, d14593e and fd2e240; fleet job c20d11f0 passed make check at fd2e240 with mutation 0 of 58 surviving | its audit |
| 819fce0f | open | nothing yet | spread a chunk's build over frames, measured on an unloaded node and the S23 |
| 4dfb2793 | open | nothing yet | give Steering.constrain and Body.offRocks a direction for a point exactly at an obstacle's centre |

## Still to measure

- The remaining spikes: chunk building does one chunk's work in a single frame. Under load the probe
  saw single frames of up to 89 ms in `chunks.work`. The spikes need measuring on an unloaded machine
  and on the S23 before deciding how to spread that work.
