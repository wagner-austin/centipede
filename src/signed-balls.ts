/**
 * 1-Lipschitz signed-distance ball cache for all-bark queries (TreeLayout): combines a hot
 * last-hit slot, a direct-mapped 4x4x4 spatial cell cache (2 slots/cell = 128 local balls),
 * and a compact 16-slot global ring for wide balls that span multiple cells. Every stored ball
 * is an exact or conservative lower bound on woodGap, so nearby queries across legs, feelers
 * and substeps resolve in O(1) without touching the triangle hash.
 */
import { held } from "./util.js";

/** One cached 1-Lipschitz all-bark signed distance ball (exact=false means lower bound only: woodGap >= gap). */
export interface SignedBall {
  x: number;
  y: number;
  z: number;
  gap: number;
  exact: boolean;
}

const RING_SIZE = 16;
const CELL_COUNT = 64;
const SLOTS_PER_CELL = 2;
/** Minimum |gap| to retain in the rotating wide-ball ring (slot 0 always keeps the most recent hit). */
const RING_MIN = 0.015;

const emptyBall = (): SignedBall => ({ x: NaN, y: NaN, z: NaN, gap: -Infinity, exact: false });
const cellOf = (x: number, y: number, z: number): number =>
  (Math.floor(x) & 3) | ((Math.floor(y) & 3) << 2) | ((Math.floor(z) & 3) << 4);

export class SignedBallCache {
  private readonly slack: number;
  private readonly ring: SignedBall[] = [];
  private ringNext = 1;
  private readonly cells: SignedBall[] = Array.from({ length: CELL_COUNT * SLOTS_PER_CELL }, emptyBall);
  private readonly cellTurn = new Uint8Array(CELL_COUNT);
  private lastHit: SignedBall = emptyBall();

  constructor(slack: number) {
    this.slack = slack;
  }

  /** Record a 1-Lipschitz signed-distance ball into both the local spatial cell and the global ring. */
  record(x: number, y: number, z: number, gap: number, exact: boolean): void {
    const ring = this.ring;
    if (ring.length === 0) {
      ring.push({ x, y, z, gap, exact });
    } else {
      const latest = held(ring[0], 0, ring.length);
      latest.x = x; latest.y = y; latest.z = z; latest.gap = gap; latest.exact = exact;
    }
    if (Math.abs(gap) > RING_MIN) {
      if (ring.length < RING_SIZE) {
        ring.push({ x, y, z, gap, exact });
      } else {
        const slot = held(ring[this.ringNext], this.ringNext, ring.length);
        slot.x = x; slot.y = y; slot.z = z; slot.gap = gap; slot.exact = exact;
        this.ringNext = this.ringNext + 1 < RING_SIZE ? this.ringNext + 1 : 1;
      }
    }
    const c = cellOf(x, y, z), turn = held(this.cellTurn[c], c, CELL_COUNT);
    const local = held(this.cells[c * SLOTS_PER_CELL + turn], c * SLOTS_PER_CELL + turn, this.cells.length);
    local.x = x; local.y = y; local.z = z; local.gap = gap; local.exact = exact;
    this.cellTurn[c] = turn ^ 1;
    this.lastHit = local;
  }

  /** Whether any cached ball certifies woodGap(x, y, z) >= threshold without square roots. */
  clearWithin(x: number, y: number, z: number, threshold: number): boolean {
    const ring = this.ring, rLen = ring.length;
    if (rLen === 0) return false;
    const slack = this.slack, need = slack + threshold;
    const hot = this.lastHit;
    let m = hot.gap - need;
    if (m >= 0) {
      const dx = x - hot.x;
      if (dx <= m && dx >= -m) {
        const dy = y - hot.y;
        if (dy <= m && dy >= -m) {
          const dz = z - hot.z;
          if (dx * dx + dy * dy + dz * dz <= m * m) return true;
        }
      }
    }
    const base = cellOf(x, y, z) * SLOTS_PER_CELL;
    for (let s = 0; s < SLOTS_PER_CELL; s++) {
      const b = held(this.cells[base + s], base + s, this.cells.length);
      m = b.gap - need;
      if (m < 0) continue;
      const dx = x - b.x;
      if (dx > m || dx < -m) continue;
      const dy = y - b.y;
      if (dy > m || dy < -m) continue;
      const dz = z - b.z;
      if (dx * dx + dy * dy + dz * dz <= m * m) { this.lastHit = b; return true; }
    }
    for (let i = 0; i < rLen; i++) {
      const b = held(ring[i], i, rLen);
      m = b.gap - need;
      if (m < 0) continue;
      const dx = x - b.x;
      if (dx > m || dx < -m) continue;
      const dy = y - b.y;
      if (dy > m || dy < -m) continue;
      const dz = z - b.z;
      if (dx * dx + dy * dy + dz * dz <= m * m) { this.lastHit = b; return true; }
    }
    return false;
  }

  /** Classify (x, y, z) against `whisker`: 1 certified outside, -1 certified inside, 0 unknown. */
  classify(x: number, y: number, z: number, whisker: number): -1 | 0 | 1 {
    const ring = this.ring, rLen = ring.length;
    if (rLen === 0) return 0;
    const slack = this.slack, outOff = whisker + slack, inOff = whisker - slack;
    const base = cellOf(x, y, z) * SLOTS_PER_CELL;
    const total = 1 + SLOTS_PER_CELL + rLen;
    for (let idx = 0; idx < total; idx++) {
      const b = idx === 0
        ? this.lastHit
        : idx <= SLOTS_PER_CELL
          ? held(this.cells[base + idx - 1], base + idx - 1, this.cells.length)
          : held(ring[idx - 1 - SLOTS_PER_CELL], idx - 1 - SLOTS_PER_CELL, rLen);
      const outM = b.gap - outOff;
      if (outM >= 0) {
        const dx = x - b.x;
        if (dx <= outM && dx >= -outM) {
          const dy = y - b.y;
          if (dy <= outM && dy >= -outM) {
            const dz = z - b.z;
            if (dx * dx + dy * dy + dz * dz <= outM * outM) { this.lastHit = b; return 1; }
          }
        }
      } else if (b.exact) {
        const inM = inOff - b.gap;
        if (inM > 0) {
          const dx = x - b.x;
          if (dx < inM && dx > -inM) {
            const dy = y - b.y;
            if (dy < inM && dy > -inM) {
              const dz = z - b.z;
              if (dx * dx + dy * dy + dz * dz < inM * inM) { this.lastHit = b; return -1; }
            }
          }
        }
      }
    }
    return 0;
  }

  /**
   * 1-Lipschitz lower bound on woodGap(x, y, z) from cached balls, or NaN when empty.
   * Stops early once any ball certifies `enough`.
   */
  lower(x: number, y: number, z: number, enough = Infinity): number {
    if (this.ring.length === 0) return NaN;
    const slack = this.slack;
    let best = -Infinity;
    const consider = (b: SignedBall): boolean => {
      const cap = b.gap - slack;
      if (cap <= best) return false;
      const dx = x - b.x, dy = y - b.y, dz = z - b.z, d2 = dx * dx + dy * dy + dz * dz;
      if (best > -Infinity) {
        const need = cap - best;
        if (d2 >= need * need) return false;
      }
      best = Math.max(best, cap - Math.sqrt(d2));
      return best >= enough;
    };
    const base = cellOf(x, y, z) * SLOTS_PER_CELL;
    if (consider(held(this.cells[base], base, this.cells.length))) return best;
    if (consider(held(this.cells[base + 1], base + 1, this.cells.length))) return best;
    for (const b of this.ring) if (consider(b)) return best;
    return best;
  }
}
