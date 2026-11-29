/**
 * What the simulation measures about itself as it runs: the invariants a walk must keep (feet on the
 * ground and out of rocks, legs within reach and out of the surface, belly clear) and how often each
 * was strained. Tests and the soak read these.
 */

export interface BugStats {
  minFootRock: number;
  minBodyRock: number;
  /** The nearest any segment's middle came to a wall (bark too tall or steep to stand on). */
  minBodyWall: number;
  kneeInRock: number;
  minFootGround: number;
  maxStretch: number;
  stretchOver: number;
  kneeOverPlate: number;
  legFrames: number;
  forcedSteps: number;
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
  /** Swings that ended with no foothold to come down on, so the foot swung again, held up. */
  missedFootholds: number;
}

/** Fresh statistics, nothing yet measured. */
export const newStats = (): BugStats => ({
  minFootRock: Infinity, minBodyRock: Infinity, minBodyWall: Infinity, kneeInRock: 0, minFootGround: Infinity,
  maxStretch: 0, stretchOver: 0, kneeOverPlate: 0, legFrames: 0, forcedSteps: 0,
  minSelf: Infinity, nonFinite: 0, frames: 0, pauses: 0, hugFrames: 0, headOnStone: 0, stonesClimbed: 0,
  bellyClip: 0, maxBellyDepth: 0, legInSurface: 0, aerialFrames: 0, missedFootholds: 0,
});
