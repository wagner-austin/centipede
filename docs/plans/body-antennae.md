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

## Tests

Every test goes through the real Game in Chromium. Each is seen to fail first, and mutation testing
over the changed source leaves no survivor.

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
