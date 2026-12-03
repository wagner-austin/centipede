# A textured body and softer, slower antennae

The operator, 2026-11-27: "can we make the body aszxc bit tdxtured? also the anetnna seem too stiff
and too fast moving."

Revision 2 takes in the Codex plan and source review on board task 7bfca45b's thread.

## Why the antennae look that way

Read from the code at 783400c (repo centipede):

- **Too fast.** writeAntennae and writeUltimate (src/feelers.ts) run every motion on the centipede's
  own clock, `t: this.t` from src/centipede.ts. Since the tempo work that clock runs TEMPO = 3 times
  game time, so every antenna motion tripled. The rates were set at TEMPO 1:
  - yaw: 2.4, 5.1 and 11 rad/s;
  - pitch: 3.0 and 7.3 rad/s;
  - the wave along the antenna: 5.2 and 4.1 rad/s;
  - all up to 1.9 times faster when stopped (`busy`).

  `sin(t * rate * busy)` also jumps phase whenever `busy` changes with speed.
- **Too stiff.** Each article's direction is a sum of sines worked fresh every frame. Nothing
  carries over between frames, so a head turn swings the whole antenna at once, with no lag and no
  follow-through.
- **Clearance is weaker than it looks.** `clear` lifts only each article's end in y. A segment
  between two clear ends can cross a rock, and lifting an end changes the article's length.

## Contracts

1. **Clock.**
   - The feelers run on Game.t: the game's unscaled, capped simulation time (loop.ts caps a step at
     1/20 s). It pauses and stalls with the game and does not take TEMPO.
   - A test in tests/browser/tempo.test.ts currently redraws the ultimate legs with bug.t and
     requires equality. That assertion moves to the new clock; the body and locomotion timing
     checks stay.
2. **One oscillator per motion, phase-continuous.**
   - Each sweep or flick is an oscillator whose phase is integrated, `phase += rate(busy) * dt`.
   - A change in `busy` changes the rate, never the phase, so moving between walking and idling is
     smooth.
3. **State lives on the animal and steps in simulation time.**
   - Each centipede owns its feelers' state, initialised deterministically and advanced in
     simulation steps. Drawing only reads the pose, so stiffness and rates do not change with frame
     rate.
   - Centipede.shift translates the state on a world wrap, so no article spans 2000 units.
4. **What the flex is.**
   - Each article's direction follows its target, the oscillators plus head attitude, through a
     damped spring in the head's frame. The response gets softer toward the tip.
   - A head turn then leaves a lag that travels out along the antenna and settles within stated
     bounds of lag, overshoot and settling time.
   - Amplitude means angular excursion relative to the head (or tail) frame, never endpoint travel:
     a rigid tip travels farther simply by being farther out.
   - Article length and attachment are kept exactly. State stays finite.
5. **Clearance of the drawn segment.**
   - Every article, as a segment and as the tube drawn on it, stays clear of the ground and rocks,
     sides of rocks included. Article length is kept, so clearance turns the article rather than
     stretching it.
   - One pose feeds both the instance matrices and the butterfly touch points, after clearance.
   - The ultimate legs share the solver and the clearance.
6. **The body texture extends what is there.**
   - src/model.ts already paints the plates a colour map and bump map, and the flank a colour map.
     The same seeded texture source gains a cuticle normal map and a roughness map: grain, pits and
     setae bases. Data maps go through canvasTexture(..., false). Three 0.160.0 reads roughness
     from the green channel.
   - The normal map replaces the plate bump map, since three's normal_fragment_maps puts the normal
     map ahead of the bump map with `elif`: both assigned do not combine.
   - The colour bands stay. There is one texture-generation owner and no parallel path.

## Frozen targets (revision 3)

Fixed before implementation, from the Codex re-review on 7a977f8b. These are chosen parameters, not
measured truths. The reference is the build at 7d94371 (repo centipede), pinned by its source, with
TEMPO 3 and the feelers on the centipede's own clock.

- **Rates.** Every feeler oscillator's rate on Game.t is its TEMPO-1 rate times 0.6, which is a
  fifth of the reference's tripled rate. The stopped-animal `busy` factor's ceiling falls from 1.9
  to 1.4.
- **Measured reduction**, in matched conditions: the same seed, the same input history and the same
  head motion.
  - In steady idle and in steady walking, the dominant angular frequency of the antenna base and of
    the tip, and of the ultimate legs' base and tip, relative to the head or tail frame, is at most
    40 percent of the reference's.
  - Peak angular speed is likewise at most 40 percent of the reference's.
  - Each still moves with at least 20 percent of the reference's angular amplitude, so it cannot
    pass by standing still.
- **Head-turn response.** A 90 degree head turn made over 0.25 s of game time, with no oscillation,
  is read from the delivered instance matrices:
  - the tip's angle relative to the head reaches half the turn at least 0.08 s after the base's;
  - it overshoots by at most 25 percent of the turn;
  - it settles within 5 percent of its rest angle by 1.2 s after the turn.

  A rigid response, where the tip's local state is simply rotated with the head, fails the lag
  clause. The spring is integrated against the change of the head frame, not just carried by it.
- **Wording.** The phase advances continuously through idle and walk transitions. A world wrap
  translates world positions and keeps the pose relative to the head. Comparisons across step sizes
  use the same input and head-motion history, within a stated tolerance.

## The cuticle

The design the plate's normal and roughness maps are made from, which tests/browser/cuticle.test.ts
rebuilds texel by texel from this section and requires the delivered maps to match.

- **Tile.** 256 by 256 texels, x along u and y along v from v = 0, wrapped at every edge, drawn from
  one seededRandom(12) stream (src/world/random.ts) in the order below.
- **Grain.** Two octaves, the first of 64 by 64 lattice cells at amplitude 0.3, the second of 128 by
  128 at 0.15. Each octave first draws its lattice values in [0, 1), row by row. A texel's octave
  value is the lattice interpolated at (x / 256 * cells, y / 256 * cells), bilinearly with each
  fraction f eased to f²(3 - 2f), wrapped. Height is the sum of the octaves, 0 to 0.45.
- **Grain roughness.** 0.5 - 0.2 h, so the grain's high points are the polished ones.
- **Pits.** 260, then **sockets**, 40. Each draws its centre x, its centre y (each a draw times 256)
  and its radius r: 1 + a draw for a pit, 1.5 + a draw for a socket. It touches every texel within
  2r of its rounded centre on both axes (the square from round(c) - ceil(2r) to round(c) + ceil(2r)),
  q being the texel's distance from the true centre over r:
  - a pit adds -0.25 exp(-2q²) to the height; a socket adds 0.25 exp(-2q²) - 0.2 exp(-16q²), a dome
    0.05 high at its centre with the hair's pit in it;
  - each draws the roughness toward its dullness, 0.75 for a pit and 0.65 for a socket, by
    exp(-2q²): r += (dull - r) exp(-2q²).
  Features apply one after another in that order.
- **Maps.** Row y of the tile is image row 255 - y, which three.js's flipped upload puts back at
  v = y / 256. The normal map is (-sx, -sy, 1) normalised, packed (c / 2 + 1/2) 255 rounded per
  channel, where sx and sy are the wrapped central differences of the height times the relief, 2.5.
  The roughness map is grey at the roughness times 255, rounded. Both are opaque and go through
  canvasTexture(..., false), with no colour space.
- **Material.** normalScale (1, 1) and roughness 1, so the map's green is the roughness. Kept from
  917fdeb: white, the colour map (plateCanvas(11), sRGB), clearcoat 0.55, clearcoat roughness 0.3,
  environment intensity 0.6.
- **Why Gaussian.** A first version at relief 6 with larger hard-edged pits read as craters in a
  close render and was toned down; its hard edges and branches also made mutants no render could
  tell apart, so the profiles are Gaussian.

## Tests

These acceptance tests go through the real Game in Chromium and are seen to fail before the fix.
Use the [required validation contract](trees.md#tests); exhaustive mutation is no longer a landing
gate, and the Makefile provides targeted mutation only as an optional diagnostic.

- **Rates**, measured relative to the head frame (and the tail frame for the ultimate legs) during
  steady idle and steady walking:
  - numeric bands for angular rate and amplitude at the base and at the tip;
  - a cap on peak angular speed and on high-frequency energy;
  - a lower bound, so standing still cannot pass.
- **Clock:**
  - equal elapsed game time in different step sizes gives the same pose within a stated tolerance;
  - a render-only call (dt 0) moves nothing;
  - a world wrap moves nothing relative to the head;
  - a fresh game starts from the same state.
- **Transitions:** idle to walk and back changes no oscillator phase.
- **Flex:** a controlled head turn, measured from the delivered instance matrices:
  - the tip's angle relative to the head lags the base's and settles within the stated bounds;
  - article lengths are unchanged;
  - all state stays finite.

  The test tells this apart from the existing travelling-wave offsets.
- **Clearance:**
  - drawn segments clear the ground and the tops and sides of rocks during sudden turns beside a
    rock;
  - touch points equal the drawn article ends after clearance;
  - a butterfly catch and a miss happen through the Game;
  - the ultimate legs are in the same suite.
- **Texture**, with a fixed body mask, pose, camera, light, exposure and DPR:
  - the rendered body differs from the pinned pre-change render;
  - neutralising the normal map, and separately the roughness map, each measurably changes it, so
    both are proved to reach the screen.
- **S23:** the operator reviews the normal view and a close-up. The frame time is compared with the
  published build's.
