/**
 * The butterfly collection kept between visits: how many of each species have been caught, saved as
 * JSON in this browser's localStorage. A collection holds a count for every species, so reading one
 * never needs a default. Decoding is strict: what was stored must be exactly what encode writes (every
 * species, each a whole number of catches), or it is refused by name.
 */
import { SPECIES, SpeciesId } from "./species.js";

export const STORE_KEY = "centipede.butterflies.v1";
export const POSE_STORE_KEY = "centipede.pose.v1";

/** Somewhere the collection is kept. */
export interface CollectionStore {
  /** The collection, or null when nothing was ever saved. */
  load(): Record<SpeciesId, number> | null;
  save(counts: Readonly<Record<SpeciesId, number>>): void;
}

/** The centipede's safe ground location and camera view saved between visits. */
export interface SavedPose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly az: number;
  readonly el: number;
  readonly dist: number;
}

/** Somewhere the centipede's location and camera view are kept. */
export interface PoseStore {
  /** The saved pose, or null when nothing was ever saved. */
  load(): SavedPose | null;
  save(pose: SavedPose): void;
  clear(): void;
}

const POSE_KEYS = ["x", "z", "heading", "az", "el", "dist"] as const;

/** Encode a saved pose as JSON with its six fields in canonical order. */
export const encodePose = (pose: SavedPose): string =>
  JSON.stringify({ x: pose.x, z: pose.z, heading: pose.heading, az: pose.az, el: pose.el, dist: pose.dist });

/**
 * Decode a stored pose strictly.
 *
 * Raises:
 *   SyntaxError: when raw is not JSON.
 *   TypeError: STORED_POSE_NOT_OBJECT when it is not a JSON object.
 *   TypeError: STORED_POSE_INVALID when a field is missing, non-finite, or dist <= 0.
 *   TypeError: STORED_POSE_UNKNOWN when unknown keys are present.
 */
export function decodePose(raw: string): SavedPose {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new TypeError("STORED_POSE_NOT_OBJECT: the stored pose is not a JSON object");
  }
  const entries = new Map(Object.entries(parsed));
  const out = { x: 0, z: 0, heading: 0, az: 0, el: 0, dist: 0 };
  for (const key of POSE_KEYS) {
    const v: unknown = entries.get(key);
    if (typeof v !== "number" || !Number.isFinite(v) || (key === "dist" && v <= 0)) {
      throw new TypeError(`STORED_POSE_INVALID: the stored pose field "${key}" is ${JSON.stringify(v)}`);
    }
    out[key] = v;
    entries.delete(key);
  }
  const extra = [...entries.keys()];
  if (extra.length > 0) throw new TypeError(`STORED_POSE_UNKNOWN: the stored pose names ${extra.join(", ")}`);
  return out;
}

/** The saved pose kept in a Storage (the browser's localStorage), under POSE_STORE_KEY. */
export class BrowserPoseStore implements PoseStore {
  private readonly storage: Storage;

  constructor(storage: Storage) { this.storage = storage; }

  load(): SavedPose | null {
    const raw = this.storage.getItem(POSE_STORE_KEY);
    return raw === null ? null : decodePose(raw);
  }

  save(pose: SavedPose): void { this.storage.setItem(POSE_STORE_KEY, encodePose(pose)); }

  clear(): void { this.storage.removeItem(POSE_STORE_KEY); }
}

/** No catches of anything. */
export const emptyCounts = (): Record<SpeciesId, number> => ({
  [SpeciesId.Monarch]: 0, [SpeciesId.White]: 0, [SpeciesId.Painted]: 0, [SpeciesId.Admiral]: 0, [SpeciesId.Swallowtail]: 0,
  [SpeciesId.Buckeye]: 0, [SpeciesId.Zebra]: 0, [SpeciesId.Morpho]: 0, [SpeciesId.Sulphur]: 0, [SpeciesId.Gulf]: 0,
  [SpeciesId.Cloak]: 0, [SpeciesId.Malachite]: 0, [SpeciesId.Birdwing]: 0,
});

/** The collection as stored: every species' count, in the order SPECIES lists them. */
export const encodeCounts = (counts: Readonly<Record<SpeciesId, number>>): string =>
  JSON.stringify(Object.fromEntries(SPECIES.map(sp => [sp.id, counts[sp.id]])));

/**
 * The collection from what was stored.
 *
 * Args:
 *   raw (string): what encodeCounts wrote.
 *
 * Returns:
 *   Record<SpeciesId, number>: catches for every species.
 *
 * Raises:
 *   SyntaxError: when raw is not JSON.
 *   TypeError: STORED_COUNTS_NOT_OBJECT when it is not a JSON object.
 *   TypeError: STORED_COUNT_INVALID when a species' count is missing or not a whole number of at least 0.
 *   TypeError: STORED_SPECIES_UNKNOWN when it names a species there is none of.
 */
export function decodeCounts(raw: string): Record<SpeciesId, number> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new TypeError("STORED_COUNTS_NOT_OBJECT: the stored collection is not a JSON object");
  }
  const entries = new Map(Object.entries(parsed));
  const out = emptyCounts();
  for (const sp of SPECIES) {
    const n: unknown = entries.get(sp.id);
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
      throw new TypeError(`STORED_COUNT_INVALID: the stored count for "${sp.id}" is ${JSON.stringify(n)}`);
    }
    out[sp.id] = n;
    entries.delete(sp.id);
  }
  const extra = [...entries.keys()];
  if (extra.length > 0) throw new TypeError(`STORED_SPECIES_UNKNOWN: the stored collection names ${extra.join(", ")}`);
  return out;
}

/** The collection kept in a Storage (the browser's localStorage), under STORE_KEY. */
export class BrowserStore implements CollectionStore {
  private readonly storage: Storage;

  constructor(storage: Storage) { this.storage = storage; }

  load(): Record<SpeciesId, number> | null {
    const raw = this.storage.getItem(STORE_KEY);
    return raw === null ? null : decodeCounts(raw);
  }

  save(counts: Readonly<Record<SpeciesId, number>>): void { this.storage.setItem(STORE_KEY, encodeCounts(counts)); }
}
