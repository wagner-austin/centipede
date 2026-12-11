/** Bound diagnostic rendering density while keeping CSS controls at native size. */

/** A diagnostic override permits same-device comparisons against the default DPR 2 cap. */
export function renderRatio(deviceRatio: number, search: string): number {
  const requested = new URLSearchParams(search).get("pixelRatio");
  if (requested !== null) {
    const ratio = Number(requested);
    if (!Number.isFinite(ratio) || ratio < 0.5 || ratio > 2) {
      throw new RangeError("PIXEL_RATIO_INVALID: pixelRatio must be between 0.5 and 2");
    }
    return Math.min(deviceRatio, ratio);
  }
  return Math.min(deviceRatio, 2);
}
