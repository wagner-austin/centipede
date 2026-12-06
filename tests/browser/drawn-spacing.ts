/**
 * The drawn spacing of a real Game's walk, held to the frozen row its head path selects (board task
 * 389b1076; tests/climb/spacing-envelope.ts): each frame recorded, the drawn segment origins
 * (body.segMat) are measured pair by pair and the head's place and sideways way (framePoint) kept, and
 * at the end the walk is held to the row of the fastest its head's path was travelled and the
 * tightest turn of that path, in the rows' own terms. A walk is ticked at TICK, one own step a frame
 * (Centipede.update lives OWN_STEP / TEMPO wall seconds in one step of OWN_STEP), so its path's
 * chords are the straight steps the head took and its speed is each step's; a frame that lived any
 * other own time is refused by name. One walker serves the floor, trunk and rock walks, so each
 * reads the same origins and reports a failure the same way: the frame, the own time and the drawn
 * origins of the pair that set the least or the most.
 */
import { expect } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { BUG_SCALE, SEGMENTS, SPACING } from "../../src/dimensions.js";
import type { Game } from "../../src/game.js";
import { OWN_STEP } from "../../src/steering.js";
import { held } from "../../src/util.js";
import { SpacingRecorder, type SpacingPair } from "../climb/recorders.js";
import { envelopeFor, fastest, framePoint, tightestTurn, type FramePoint, type PathPoint } from "../climb/spacing-envelope.js";

/** The wall seconds a recorded walk ticks each frame: one own step. */
export const TICK = OWN_STEP / TEMPO;

/** The drawn origin of each segment this frame, head first. */
export function drawnOrigins(g: Game): PathPoint[] {
  return Array.from({ length: SEGMENTS }, (_, i) => {
    const e = g.bug.body.segMat(i).elements;
    return { x: held(e[12], 12, e.length), y: held(e[13], 13, e.length), z: held(e[14], 14, e.length) };
  });
}

/** Where a pair was drawn, for a failure's message. */
const where = (pair: SpacingPair | null, frame: string): string =>
  pair === null ? "no pair" : `${frame}, segments ${String(pair.i - 1)} and ${String(pair.i)} at ${JSON.stringify([pair.a, pair.b])}`;

export class DrawnSpacing {
  private readonly spacing = new SpacingRecorder();
  private readonly head: FramePoint[] = [];
  private lowAt = "";
  private highAt = "";
  private lastT = NaN;

  /** The frames recorded. */
  get frames(): number { return this.head.length; }

  /**
   * Record the game's frame `frame`, just ticked.
   *
   * Raises:
   *   Error: DRAWN_SPACING_NOT_OWN_STEP when the centipede lived other than one OWN_STEP since the last frame recorded.
   */
  add(g: Game, frame: number): void {
    const lived = g.bug.t - this.lastT;
    if (!Number.isNaN(this.lastT) && Math.abs(lived - OWN_STEP) > 1e-9) throw new Error(`DRAWN_SPACING_NOT_OWN_STEP: frame ${String(frame)} lived ${String(lived)} own seconds since the last recorded, not one step of ${String(OWN_STEP)}`);
    this.lastT = g.bug.t;
    const lo = this.spacing.low, hi = this.spacing.high;
    if (this.spacing.add(drawnOrigins(g))) {
      const label = `frame ${String(frame)}, own t ${String(g.bug.t)}`;
      if (this.spacing.low < lo) this.lowAt = where(this.spacing.lowPair, label);
      if (this.spacing.high > hi) this.highAt = where(this.spacing.highPair, label);
    }
    this.head.push(framePoint(g.bug.trail));
  }

  /** The fastest the head's path was travelled, in the rows' terms. */
  speed(): number { return fastest(this.head, OWN_STEP); }

  /** The tightest turn of the head's path, scaled to the frozen BUG_SCALE=1 rows' curvature (SPACING/R). */
  turn(): number { return tightestTurn(this.head, SPACING / 2) / BUG_SCALE; }

  /**
   * Expect the least and the most spacing drawn within the row of the speed and the turn.
   *
   * Raises:
   *   Error: SPACING_NO_ROW when no frozen row covers the speed or the turn (envelopeFor).
   */
  expectWithinRow(): void {
    const speed = this.speed(), turn = this.turn(), env = envelopeFor(speed, turn), s = this.spacing;
    const label = `fastest ${String(speed)}, turn ${String(turn)}, row ${String(env.v)}/${String(env.R)}`;
    expect(s.low, `${label}: least ${String(s.low)} against ${String(env.min)}, ${this.lowAt}`).toBeGreaterThanOrEqual(env.min);
    expect(s.high, `${label}: most ${String(s.high)} against ${String(env.max)}, ${this.highAt}`).toBeLessThanOrEqual(env.max);
  }
}
