/**
 * The Chromium launch flags come from the platform, and the browser
 * project's config takes them from the one module that knows them.
 */

import { describe, expect, it } from "vitest";

import { LINUX_CHROMIUM_ARGS, chromiumLaunchArgs } from "../../scripts/chromium-launch.js";
import { requireRecord } from "../../scripts/coverage-focus.js";
import configuration from "../../vitest.config.js";

/** Every platform Node can report, so the refusal is pinned for each one with no flags. */
const PLATFORMS: readonly NodeJS.Platform[] = [
  "aix",
  "android",
  "darwin",
  "freebsd",
  "haiku",
  "linux",
  "openbsd",
  "sunos",
  "win32",
  "cygwin",
  "netbsd",
];

describe("chromiumLaunchArgs", () => {
  it("hands linux the GPU through ANGLE over EGL", () => {
    expect(chromiumLaunchArgs("linux")).toBe(LINUX_CHROMIUM_ARGS);
    expect(LINUX_CHROMIUM_ARGS).toStrictEqual(["--enable-gpu", "--use-gl=angle", "--use-angle=gl-egl", "--ignore-gpu-blocklist"]);
  });

  it("refuses every other platform by name with the traceable code", () => {
    for (const platform of PLATFORMS.filter((name) => name !== "linux")) {
      expect(() => chromiumLaunchArgs(platform)).toThrow(`CHROMIUM_GPU_PLATFORM_UNMEASURED: no Chromium GPU backend has been measured to draw the meadow scene at a usable frame rate on "${platform}"`);
    }
  });
});

describe("vitest.config.ts", () => {
  it("launches the browser project's Chromium with exactly this platform's flags", () => {
    const projects = configuration.test?.projects;
    if (projects === undefined) throw new Error("TEST_BROWSER_PROJECTS: no configured projects");
    const browser = projects.find((project) => typeof project === "object" && "test" in project && project.test?.name === "browser");
    if (typeof browser !== "object" || !("test" in browser)) throw new Error("TEST_BROWSER_PROJECT: no browser project");
    const provider = browser.test?.browser?.provider;
    if (provider === undefined) throw new Error("TEST_BROWSER_PROVIDER: the browser project names no provider");
    expect(provider.name).toBe("playwright");
    const options = requireRecord(provider.options, "provider.options");
    const launch = requireRecord(options["launchOptions"], "provider.options.launchOptions");
    const rawArgs = launch["args"];
    if (!Array.isArray(rawArgs) || !rawArgs.every((v): v is string => typeof v === "string")) {
      throw new Error("TEST_BROWSER_ARGS: provider.options.launchOptions.args must be string[]");
    }
    expect(rawArgs).toStrictEqual([...chromiumLaunchArgs(process.platform)]);
  });
});
