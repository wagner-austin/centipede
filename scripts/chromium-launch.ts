/**
 * The flags headless Chromium is launched with for the browser project,
 * chosen by the platform the check runs on.
 *
 * The game's scene (twenty thousand grass blades and a transmissive
 * slime) draws at a frame every few seconds under the software
 * rasteriser headless Chromium falls back to, too slow for a test to
 * drive with real input, so the browser project asks for the machine's
 * GPU through ANGLE. Which ANGLE backend exists is a fact about the
 * platform, so each platform's flags are the ones measured on it, and a
 * platform with no measurement is REFUSED by name rather than handed
 * another platform's flags or the software path: a check that ran the
 * scene at a frame every few seconds would time out in a way that reads
 * as a regression in the change under test, and one that silently
 * rendered differently would pass while measuring a different renderer.
 *
 * The measurements (board task 4b12953e, 2026-09-24): the live meadow,
 * joined as a player at 1280 by 800, its requestAnimationFrame gaps over
 * fifteen seconds, with the WebGL renderer string read back so the
 * adapter that drew is on record.
 *
 * - linux, diphtheria, the EGL flags below: ANGLE over OpenGL ES 3.2 on
 *   whichever EGL vendor glvnd offers first, which there is Mesa's Intel
 *   HD Graphics 530; 16.7 ms median, 16.8 ms p95, at the 60 Hz cap. The
 *   whole browser project passed through them from a clean export of
 *   2c2904e: 41 files, 267 tests, 301 s.
 * - linux, diphtheria, ``--use-angle=vulkan``: with the NVIDIA ICD pinned
 *   by ``VK_ICD_FILENAMES`` it draws on the RTX A2000 at the same 16.7 ms
 *   and passed the same 267 tests in 265 s; UNPINNED the page gets no
 *   WebGL2 context at all and the game stops at GAME_FAILED. It is not
 *   chosen because it works only with a driver path that is a fact about
 *   one machine's packages, and EGL needs none.
 * - linux, diphtheria, no flags: SwiftShader, 1914 ms median, 0.5 frames
 *   a second, which is the software rate this module exists to refuse.
 *
 * macOS has never run a check at all and stays refused. Windows is refused
 * too: its Direct3D 11 flags left with the last Windows node, once every
 * fleet node ran Linux (board task 8cf5ae2f).
 *
 * ``vitest.config.ts`` calls :func:`chromiumLaunchArgs` with
 * ``process.platform`` while the config loads, so a platform this module
 * has no flags for fails the check at the config, before any project
 * starts, with the platform in the message. Asset thumbnails instead use
 * the explicit software driver in ``scripts/thumbnail-renderer.ts`` so
 * their bytes do not depend on this interactive GPU profile.
 */

/**
 * The Linux flags: the GPU on, Chromium's GL through ANGLE, ANGLE over
 * the native OpenGL ES that EGL provides with no display, and Chromium's
 * blocklist ignored so a headless session is not pushed back to software
 * by the absence of a display.
 */
export const LINUX_CHROMIUM_ARGS: readonly string[] = Object.freeze([
  "--enable-gpu",
  "--use-gl=angle",
  "--use-angle=gl-egl",
  "--ignore-gpu-blocklist",
]);

/**
 * The Chromium launch flags for a platform.
 *
 * Args:
 *   platform: The platform the check runs on, as ``process.platform``
 *     spells it.
 *
 * Returns:
 *   :data:`LINUX_CHROMIUM_ARGS` for ``linux``.
 *
 * Raises:
 *   Error: ``CHROMIUM_GPU_PLATFORM_UNMEASURED`` for every other platform,
 *     naming it, because no ANGLE backend has been measured to draw the
 *     meadow scene at a usable frame rate there and the software
 *     rasteriser is known not to.
 */
export function chromiumLaunchArgs(platform: NodeJS.Platform): readonly string[] {
  if (platform === "linux") return LINUX_CHROMIUM_ARGS;
  throw new Error(
    `CHROMIUM_GPU_PLATFORM_UNMEASURED: no Chromium GPU backend has been measured to draw the meadow ` +
      `scene at a usable frame rate on ${JSON.stringify(platform)}; the browser project runs on linux ` +
      `(ANGLE over EGL) and refuses the software rasteriser, which ` +
      `draws the scene at a frame every few seconds. Measure a backend on this platform and record it ` +
      `in scripts/chromium-launch.ts.`,
  );
}
