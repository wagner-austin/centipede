/** Bound mobile and desktop GPU rendering workload while keeping CSS controls at native size. */

/** Narrow-viewport threshold (CSS px) used for phone GPU budgets (textures, DPR, shadows, MSAA). */
export const PHONE_MAX_VIEWPORT = 768;

/** True on phone-sized viewports where GPU memory bandwidth is the primary frame-time bottleneck. */
export function isPhoneViewport(width: number, height: number): boolean {
  return Math.min(width, height) <= PHONE_MAX_VIEWPORT;
}

/** Cap default render density at 1.5x on phones (44% fewer fragments than 2x) and 2x on desktop; ?pixelRatio overrides. */
export function renderRatio(deviceRatio: number, search: string, width = Infinity, height = Infinity): number {
  const requested = new URLSearchParams(search).get("pixelRatio");
  if (requested !== null) {
    const ratio = Number(requested);
    if (!Number.isFinite(ratio) || ratio < 0.5 || ratio > 2) {
      throw new RangeError("PIXEL_RATIO_INVALID: pixelRatio must be between 0.5 and 2");
    }
    return Math.min(deviceRatio, ratio);
  }
  const cap = isPhoneViewport(width, height) ? 1.5 : 2;
  return Math.min(deviceRatio, cap);
}

/** Directional shadow map resolution: 1024 on phones (4x fewer shadow pixels), 2048 on desktop. */
export function shadowMapSize(width: number, height: number): 1024 | 2048 {
  return isPhoneViewport(width, height) ? 1024 : 2048;
}

/** Offscreen HDR EffectComposer MSAA samples: 0 on phones to avoid HalfFloat MSAA resolves, 2 on desktop. */
export function composerSamples(width: number, height: number): 0 | 2 {
  return isPhoneViewport(width, height) ? 0 : 2;
}
