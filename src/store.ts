/**
 * The butterfly collection kept between visits: how many of each species have been caught, saved as
 * JSON in this browser's localStorage. Decoding is strict: what was stored must be exactly what
 * encode writes (every species, each a whole number of catches), or it is refused by name.
 */
import { SPECIES } from "./species.ts";

export const STORE_KEY = "centipede.butterflies.v1";

/** Catches by species id. */
export interface Counts { readonly [id: string]: number }

/** Somewhere the collection is kept. */
export interface CollectionStore {
  /** The collection, or null when nothing was ever saved. */
  load(): Counts | null;
  save(counts: Counts): void;
}

/** No catches of anything. */
export const emptyCounts = (): Record<string, number> => Object.fromEntries(SPECIES.map(sp => [sp.id, 0]));

/** The collection as stored. */
export const encodeCounts = (counts: Counts): string => JSON.stringify(Object.fromEntries(SPECIES.map(sp => [sp.id, counts[sp.id] ?? 0])));

/**
 * The collection from what was stored.
 *
 * Args:
 *   raw (string): what encodeCounts wrote.
 *
 * Returns:
 *   Record<string, number>: catches for every species.
 *
 * Raises:
 *   SyntaxError: when raw is not JSON.
 *   TypeError: STORED_COUNTS_NOT_OBJECT when it is not a JSON object.
 *   TypeError: STORED_COUNT_INVALID when a species' count is missing or not a whole number of at least 0.
 *   TypeError: STORED_SPECIES_UNKNOWN when it names a species there is none of.
 */
export function decodeCounts(raw: string): Record<string, number> {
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

  load(): Counts | null {
    const raw = this.storage.getItem(STORE_KEY);
    return raw === null ? null : decodeCounts(raw);
  }

  save(counts: Counts): void { this.storage.setItem(STORE_KEY, encodeCounts(counts)); }
}

/** The collection kept in memory for this page only: a test run's, which never touches the browser's. */
export class MemoryStore implements CollectionStore {
  private raw: string | null = null;

  load(): Counts | null { return this.raw === null ? null : decodeCounts(this.raw); }

  save(counts: Counts): void { this.raw = encodeCounts(counts); }
}
