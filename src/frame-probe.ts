/**
 * The frame-time probe for measuring on the phone (docs/plans/trees.md, "Measured frame time on the
 * S23"): `?frames=<seconds>` in the page's address waits out a warm-up, records the interval of every
 * animation frame for that many seconds, then reports the median and 95th-percentile frame time with
 * the draw calls and triangles of the frames measured, as text on the page, where the phone's screen
 * reader reads it back without Chrome DevTools. Optional CPU phases distinguish simulation from
 * rendering submission; interrupted windows are explicitly invalidated.
 */

/** Default settling interval after construction (ms); it does not guarantee texture residency. */
export const WARM_UP = 5000;

/** Optional settling time in seconds for comparing warm rendering separately from startup. */
export function probeWarmup(value: string | null): number {
  if (value === null) return WARM_UP;
  const seconds = Number(value);
  if (value.trim() === "" || !Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError("WARMUP_INVALID: warmup must be a nonnegative number of seconds");
  }
  return seconds * 1000;
}

/**
 * The p-th percentile of sorted values by the nearest rank: the smallest value at least p percent of
 * them are at or below.
 *
 * Args:
 *   sorted (readonly number[]): the values, ascending; at least one.
 *   p (number): the percentile, in (0, 100].
 *
 * Returns:
 *   number: the value at rank ceil(p / 100 * n).
 *
 * Raises:
 *   RangeError: PROBE_EMPTY when there are no values.
 */
export function percentile(sorted: readonly number[], p: number): number {
  const v = sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
  if (v === undefined) throw new RangeError("PROBE_EMPTY: no frames were recorded");
  return v;
}

/** What one frame drew: the renderer's draw calls and triangles. */
export interface Drawn { readonly calls: number; readonly triangles: number }
/** CPU phase durations, including WebGL submission and possible driver stalls, not GPU timer queries. */
export interface FrameCosts { readonly bugMs: number; readonly chunkMs: number; readonly treeMs: number; readonly renderMs: number }

/**
 * Frame intervals and what each frame drew, recorded over a window after the warm-up.
 *
 * - frame(now, drawn): take a frame just drawn at `now` (ms), recording its interval from the last and
 *   what it drew if the window is open; returns the report when this frame closes the window, else null.
 * - report(): the report, once the window has closed, else null.
 */
export interface FrameProbe {
  readonly frame: (now: number, drawn: Drawn, costs?: FrameCosts) => string | null;
  readonly report: () => string | null;
  readonly interrupt: () => void;
}

/**
 * A probe recording from WARM_UP after the page's first frame for `seconds`.
 *
 * Args:
 *   seconds (number): how long to record.
 *   now (number): the clock at the page's first frame (ms).
 *
 * Returns:
 *   FrameProbe: the probe, its window not yet open.
 */
export function frameProbe(seconds: number, now: number, warmup: number = WARM_UP): FrameProbe {
  const from = now + warmup, to = from + seconds * 1000;
  const gaps: number[] = [], calls: number[] = [], triangles: number[] = [];
  const phases: Record<keyof FrameCosts, number[]> = { bugMs: [], chunkMs: [], treeMs: [], renderMs: [] };
  let last = now, report: string | null = null;
  const frame = (at: number, drawn: Drawn, costs?: FrameCosts): string | null => {
    const gap = at - last;
    last = at;
    if (report !== null || at <= from) return null;
    gaps.push(gap);
    calls.push(drawn.calls);
    triangles.push(drawn.triangles);
    if (costs !== undefined) {
      phases.bugMs.push(costs.bugMs);
      phases.chunkMs.push(costs.chunkMs);
      phases.treeMs.push(costs.treeMs);
      phases.renderMs.push(costs.renderMs);
    }
    if (at < to) return null;
    const ms = (v: number): string => v.toFixed(1);
    const by = (a: number, b: number): number => a - b;
    const g = [...gaps].sort(by), c = [...calls].sort(by), t = [...triangles].sort(by);
    report = `frames ${g.length} median ${ms(percentile(g, 50))} ms p95 ${ms(percentile(g, 95))} ms`
      + ` calls ${percentile(c, 50)}/${percentile(c, 95)} triangles ${percentile(t, 50)}/${percentile(t, 95)}`;
    if (phases.bugMs.length > 0) {
      for (const [name, values] of Object.entries(phases)) {
        values.sort(by);
        report += `\nCPU ${name} ${ms(percentile(values, 50))}/${ms(percentile(values, 95))}`;
      }
    }
    return report;
  };
  const interrupt = (): void => { if (report === null) report = "frames interrupted: reload to measure an uninterrupted run"; };
  return { frame, report: () => report, interrupt };
}
