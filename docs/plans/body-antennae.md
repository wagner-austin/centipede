# A textured body and softer, slower antennae

The operator, 2026-11-27: "can we make the body aszxc bit tdxtured? also the anetnna seem too stiff
and too fast moving."

## Why the antennae look that way

Read from the code at 783400c (repo centipede):

- **Too fast.** writeAntennae (src/feelers.ts) runs its sweeps, flicks and the wave along the
  antenna on the centipede's own clock (`t: this.t` in src/centipede.ts). Since the tempo work that
  clock runs TEMPO = 3 times the wall clock, so every antenna motion tripled. Its rates were set at
  TEMPO 1: 2.4, 5.1 and 11 rad/s of yaw, 3.0 and 7.3 of pitch, and 5.2 and 4.1 along the wave, up to
  1.9 times faster when stopped (`busy`).
- **Too stiff.** Each article's direction is a sum of sines evaluated fresh every frame. Nothing
  carries over from one frame to the next, so the whole antenna turns at once, with no lag from base
  to tip, no follow-through when the head turns, and no droop that grows toward the thin tip.

## What to build

1. **Rate.**
   - The antenna motion runs at a rate set on the wall clock, slower than today's tripled one. The
     ultimate legs (writeUltimate) share the problem and get the same treatment.
   - The operator judges the result on the S23. The test pins the measured rates, so a later change
     cannot silently speed them back up.
2. **Flex.**
   - Each article follows the one before it with a lag that grows toward the tip, like a thin whip:
     a damped follow of each article's direction toward its target, carried frame to frame.
   - A head turn then travels out along the antenna, and the tip trails and overshoots a little.
   - Clearance off the ground and rocks (`clear`) still holds every frame.
   - The touch points used to catch butterflies stay where the drawn antenna is.
3. **Body texture.**
   - The plates and flank get a fine cuticle texture: grain, pits and setae bases, as a normal and
     roughness map painted on a canvas like the existing textures (src/canvas.ts, src/model.ts).
   - The colour bands stay as they are.
   - All textures stay lifted from one source; nothing is forked.

## Tests

- Antenna rate, on the wall clock: the dominant angular frequency of an antenna's base direction,
  sampled through real game ticks, is below a stated bound, worked from the chosen rates.
- Flex, through real game ticks with a sudden head turn:
  - the tip's direction lags the base's by a measurable delay;
  - the tip's motion keeps a larger amplitude than the base's;
  - no article enters the ground or a rock.
- Texture: the body material carries the normal and roughness maps. Rendered pixel variance over the
  body in a Chromium screenshot rises above the untextured build's, with the same camera and light.
- Each test is seen to fail first. Mutation testing over the changed source leaves no survivor.
