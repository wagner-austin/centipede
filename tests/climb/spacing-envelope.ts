/**
 * How far apart a climbing centipede's drawn segments may be, held to what the same Trail drew on flat
 * ground (board task 389b1076, obligations (a) and (b) of post 7a5f354c).
 *
 * floor-spacing-917fdeb-wide.jsonl holds 140 rows measured at centipede 917fdeb by the script beside
 * it, floor-spacing-917fdeb-wide.calibrate.ts.txt (sha256 ecd659d8...d8fb9d1c, its bytes as run, its
 * imports reading a worktree of 917fdeb): the real Trail walked on flat ground at five speeds, seven
 * turn radii and four frame rates, the first 3 s of each 8 s walk dropped, each row the least and most
 * distance between consecutive drawn segments over SPACING. The file's own sha256 is
 * 7bbf85a0...4c61bf90ab. Its radii reach 0.6 and 0.5 because steering turns at up to
 * v / MIN_TURN_RADIUS + 0.15 radians a second of the commanded v while the body moves at what its
 * legs push, so its path turns tighter than 0.75 at every speed (test claim on board task 389b1076);
 * the run's other 100 rows are, byte for byte, the 100 first measured with radii to 0.75 (sha256
 * e9b7cc9e...0be80d02, post 7a5f354c). The rows are frozen: they are never measured again from a
 * changed Trail, and a rerun is a drift report, never a bound.
 *
 * A climbing run is held to the row of the nearest speed at or above the fastest its head's path was
 * travelled (fastest) and the nearest radius at or below the tightest turn of that path (tightestTurn),
 * both in the rows' own terms, over every frame rate of that row, widened by SLACK; a speed or radius within ROUNDING of
 * a row's is that row's. A run faster than the fastest row or tighter than the tightest has no row
 * and is refused by name. Each row's own run, driven again on today's Trail and recorded so, is held
 * to that row, and draws within the circle oracle's spread for its turn and sway widened by SLACK,
 * where 917fdeb's arc-laid joints bunched it under the row on a tight turn (spacing-selector.test.ts).
 */
import * as THREE from "three";
import rowsText from "./floor-spacing-917fdeb-wide.jsonl?raw";
import type { Trail } from "../../src/trail.js";
import { held } from "../../src/util.js";

/** How much wider than its row a climbing run may be, as a fraction of SPACING. */
export const SLACK = 0.005;

/**
 * How far, as a fraction of itself, a measured speed or turn may stand from a row's and be that
 * row's: a frame's travel is the difference of two positions some tens of units from the origin, each
 * held to about 7e-15, so at the slowest row, 0.8 at 144 frames a second (0.0167 a frame), it is
 * good to about 1e-12 of itself; rows lie at least 0.13 of themselves apart.
 */
export const ROUNDING = 1e-9;

/** One frozen row: speed (units a second), turn radius (Infinity: straight), frame rate, and the least and most spacing over SPACING. */
export interface FloorRow { readonly v: number; readonly R: number; readonly hz: number; readonly min: number; readonly max: number }

/** The spacing a run is held to, over SPACING, and the row's speed and radius it came from. */
export interface Envelope { readonly v: number; readonly R: number; readonly min: number; readonly max: number }

/** A point of a recorded path. */
export interface PathPoint { readonly x: number; readonly y: number; readonly z: number }

/** A point of a recorded path and the body's sideways way there, unit. */
export interface FramePoint extends PathPoint { readonly rx: number; readonly ry: number; readonly rz: number }

const _c = new THREE.Vector3(), _n = new THREE.Vector3(), _r = new THREE.Vector3();

/**
 * Where a trail's body rides over its head (Trail.overHead) and its sideways way there: the head's
 * way out crossed with its forward, as Trail.pose squares its frame, before the undulation.
 *
 * Args:
 *   trail (Trail): the trail, as it stands.
 *
 * Returns:
 *   FramePoint: a fresh point.
 */
export function framePoint(trail: Trail): FramePoint {
  const h = trail.head;
  trail.overHead(_c);
  _r.crossVectors(_n.set(h.nx, h.ny, h.nz), trail.fwd).normalize();
  return { x: _c.x, y: _c.y, z: _c.z, rx: _r.x, ry: _r.y, rz: _r.z };
}

const requireNumber = (row: Record<string, unknown>, key: string, line: number): number => {
  const v = row[key];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`FLOOR_ROW_FIELD: line ${String(line)}'s ${key} is not a finite number`);
  return v;
};

/**
 * The rows a frozen file holds: one JSON object a line with v, R (null for straight), hz, min and
 * max, and a last line holding the envelope over them all.
 *
 * Raises:
 *   Error: FLOOR_ROW_FIELD for a field missing or not a number, FLOOR_ROW_SHAPE for a line that is not an object.
 */
export function decodeRows(text: string): FloorRow[] {
  const lines = text.trim().split("\n");
  return lines.slice(0, -1).map((line, k) => {
    const raw: unknown = JSON.parse(line);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(`FLOOR_ROW_SHAPE: line ${String(k + 1)} is not an object`);
    const row = Object.fromEntries(Object.entries(raw));
    const R = row["R"] === null ? Infinity : requireNumber(row, "R", k + 1);
    return { v: requireNumber(row, "v", k + 1), R, hz: requireNumber(row, "hz", k + 1), min: requireNumber(row, "min", k + 1), max: requireNumber(row, "max", k + 1) };
  });
}

/** The frozen rows of centipede 917fdeb. */
export const FLOOR_ROWS: readonly FloorRow[] = decodeRows(rowsText);

/**
 * The spacing a run travelled at `speed`, whose head path turns no tighter than `tightest`, is held
 * to: its row's least and most over every frame rate, widened by SLACK.
 *
 * Raises:
 *   Error: SPACING_NO_ROW when no row's speed is at or above it, or no row's radius is at or below the turn.
 */
export function envelopeFor(speed: number, tightest: number): Envelope {
  const speeds = [...new Set(FLOOR_ROWS.map(r => r.v))].filter(v => v >= speed * (1 - ROUNDING)).sort((a, b) => a - b);
  const radii = [...new Set(FLOOR_ROWS.map(r => r.R))].filter(R => R <= tightest * (1 + ROUNDING)).sort((a, b) => b - a);
  if (speeds.length === 0 || radii.length === 0) {
    throw new Error(`SPACING_NO_ROW: a run at ${String(speed)} turning ${String(tightest)} has no frozen row (speeds to ${String(Math.max(...FLOOR_ROWS.map(r => r.v)))}, radii down to ${String(Math.min(...FLOOR_ROWS.map(r => r.R)))})`);
  }
  const v = held(speeds[0], 0, speeds.length), R = held(radii[0], 0, radii.length), rows = FLOOR_ROWS.filter(r => r.v === v && r.R === R);
  return { v, R, min: Math.min(...rows.map(r => r.min)) - SLACK, max: Math.max(...rows.map(r => r.max)) + SLACK };
}

/** The angle between two points' sideways ways. */
const turnedBetween = (a: FramePoint, b: FramePoint): number => {
  const cross = Math.hypot(a.ry * b.rz - a.rz * b.ry, a.rz * b.rx - a.rx * b.rz, a.rx * b.ry - a.ry * b.rx);
  return Math.atan2(cross, a.rx * b.rx + a.ry * b.ry + a.rz * b.rz);
};

/**
 * Each point's distance along a recorded path from its first: the chords between consecutive points
 * summed. Recorded once each own step (a walk ticked at OWN_STEP / TEMPO, so Centipede.update lives
 * each tick in one step), they are the straight steps the head was moved, the distance it travelled.
 */
const alongOf = (path: readonly FramePoint[]): number[] => {
  const along = [0];
  for (let k = 1; k < path.length; k++) {
    const a = held(path[k - 1], k - 1, path.length), b = held(path[k], k, path.length);
    along.push(held(along[k - 1], k - 1, along.length) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return along;
};

/**
 * The tightest turn of a recorded path, in the frozen rows' own terms. A frozen row's radius R is
 * the turn of its head's prescribed path, along which the body's sideways way (the trail's, before
 * the undulation) turns 1/R radians to each unit travelled, and a drawn pair's spacing moves with how
 * far that sideways way turns between them. So each point's turn is the distance along the path
 * between the points `span` before and after it, over the angle between the sideways ways there:
 * on a flat circle of radius R, R itself, the undulation's own sway never in it, and on a surface
 * whatever turns that way in the world, over a crease or round a trunk too (Infinity where it does
 * not turn).
 *
 * Args:
 *   path (readonly FramePoint[]): where the body rides over the head (Trail.overHead), with the
 *     trail's sideways way there, in order.
 *   span (number): how far along the path the outer points of each three lie, at least.
 *
 * Returns:
 *   number: the radius.
 */
export function tightestTurn(path: readonly FramePoint[], span: number): number {
  const along = alongOf(path);
  let tightest = Infinity, back = 0, ahead = 0;
  for (let k = 0; k < path.length; k++) {
    while (back < k && held(along[k], k, along.length) - held(along[back + 1], back + 1, along.length) >= span) back++;
    while (ahead < path.length - 1 && (ahead <= k || held(along[ahead], ahead, along.length) - held(along[k], k, along.length) < span)) ahead++;
    if (held(along[k], k, along.length) - held(along[back], back, along.length) < span || held(along[ahead], ahead, along.length) - held(along[k], k, along.length) < span) continue;
    const turned = turnedBetween(held(path[back], back, path.length), held(path[ahead], ahead, path.length));
    if (turned > 0) tightest = Math.min(tightest, (held(along[ahead], ahead, along.length) - held(along[back], back, along.length)) / turned);
  }
  return tightest;
}

/**
 * The fastest a recorded path was travelled: the most distance in a straight line between
 * consecutive points over the own seconds between them, in the frozen rows' terms, whose speed is
 * how fast the head was moved. It is what the legs pushed (Gait.propulsion), not what was commanded.
 * Recorded once each own step, the line between two points is the straight step the head took.
 *
 * Args:
 *   path (readonly PathPoint[]): one point each own step, in order.
 *   own (number): the own seconds a step lives.
 *
 * Returns:
 *   number: the speed.
 */
export function fastest(path: readonly PathPoint[], own: number): number {
  return Math.max(0, ...path.slice(1).map((b, k) => { const a = held(path[k], k, path.length); return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / own; }));
}
