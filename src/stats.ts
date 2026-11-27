/**
 * What the simulation measures about itself as it runs: the invariants a walk must keep (feet on the
 * ground and out of rocks, legs within reach and out of the surface, belly clear) and how often each
 * was strained. Tests and the soak read these.
 */

/** One forced early step, as it happened. */
export interface ForcedStep {
  readonly t: number;
  /** Which leg (segment index and side) and why: "lag" left behind, "reach" stretched out of reach. */
  readonly key: string;
  readonly v: number;
  readonly lag: number;
}

export interface BugStats {
  minFootRock: number;
  minBodyRock: number;
  kneeInRock: number;
  minFootGround: number;
  maxStretch: number;
  stretchOver: number;
  kneeOverPlate: number;
  legFrames: number;
  forcedSteps: number;
  readonly forcedBy: Record<string, number>;
  readonly forcedLog: ForcedStep[];
  minSelf: number;
  nonFinite: number;
  frames: number;
  pauses: number;
  hugFrames: number;
  headOnStone: number;
  stonesClimbed: number;
  bellyClip: number;
  maxBellyDepth: number;
  legInSurface: number;
  aerialFrames: number;
}

/** Fresh statistics, nothing yet measured. */
export const newStats = (): BugStats => ({
  minFootRock: Infinity, minBodyRock: Infinity, kneeInRock: 0, minFootGround: Infinity,
  maxStretch: 0, stretchOver: 0, kneeOverPlate: 0, legFrames: 0, forcedSteps: 0, forcedBy: {}, forcedLog: [],
  minSelf: Infinity, nonFinite: 0, frames: 0, pauses: 0, hugFrames: 0, headOnStone: 0, stonesClimbed: 0,
  bellyClip: 0, maxBellyDepth: 0, legInSurface: 0, aerialFrames: 0,
});
