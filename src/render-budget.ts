/** Bound the phone's HDR scene and bloom pixel workload while keeping CSS controls at native size. */

/** A diagnostic override permits same-device comparisons with the previous DPR 2 renderer. */
export function renderRatio(width: number, height: number, deviceRatio: number, search: string): number {
  const requested = new URLSearchParams(search).get("pixelRatio");
  if (requested !== null) {
    const ratio = Number(requested);
    if (!Number.isFinite(ratio) || ratio < 0.5 || ratio > 2) {
      throw new RangeError("PIXEL_RATIO_INVALID: pixelRatio must be between 0.5 and 2");
    }
    return Math.min(deviceRatio, ratio);
  }
  return Math.min(deviceRatio, Math.min(width, height) <= 768 ? 1.25 : 2);
}
