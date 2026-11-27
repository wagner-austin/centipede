/**
 * The effect vocabulary the two effect rules share (board task c96e8791):
 * which resolved callees act on the world, which names mark a failure of
 * which kind, and which verbs make a function a state change. The Python
 * guard reads the same table; ``repo-contracts/tests/cross-language-sync``
 * holds the two equal.
 */

import { describe, expect, it } from "vitest";

import {
  effectKind,
  failureKindsOfName,
  isAccessorName,
  isRestoreName,
  isVerifyName,
  leadingLifecycleVerb,
  nameTokens,
} from "../../src/guard/effect-primitives.js";

describe("effectKind", () => {
  it.each([
    ["child_process.spawn", "process"],
    ["process.kill", "process"],
    ["fetch", "network"],
    ["https.request", "network"],
    ["ssh2.Client", "ssh"],
    ["ssh2.Client.connect", "ssh"],
    ["fs.promises.rename", "file swap"],
    ["pg.Pool", "service"],
  ])("names %s a %s effect, exactly or as the head of a chain", (dotted, kind) => {
    expect(effectKind(dotted)).toBe(kind);
  });

  it.each(["child_process.spawnSyncish", "fs.readFileSync", "fetcher", "pg.types"])(
    "refuses %s, which only shares a prefix",
    (dotted) => {
      expect(effectKind(dotted)).toBeUndefined();
    },
  );
});

describe("names", () => {
  it("splits snake and camel case into lower-case words", () => {
    expect(nameTokens("_installLauncher_now")).toEqual(["install", "launcher", "now"]);
    expect(nameTokens("HTTPServerRestart")).toEqual(["http", "server", "restart"]);
    expect(nameTokens("__")).toEqual([]);
  });

  it.each([
    ["installLauncher", "install"],
    ["_restart_worker", "restart"],
    ["promote", "promote"],
    ["recordDeploy", undefined],
    ["rolloutPath", undefined],
    ["__", undefined],
  ])("reads only the leading verb of %s", (name, verb) => {
    expect(leadingLifecycleVerb(name)).toBe(verb);
  });

  it("matches verify and restore names after underscores and in any case", () => {
    expect(isVerifyName("_verifyInstall")).toBe(true);
    expect(isVerifyName("Check")).toBe(true);
    expect(isVerifyName("probePort")).toBe(true);
    expect(isVerifyName("launcherExists")).toBe(true);
    expect(isVerifyName("install")).toBe(false);
    expect(isRestoreName("_restorePrevious")).toBe(true);
    expect(isRestoreName("RollBack")).toBe(true);
    expect(isRestoreName("roll_back_to")).toBe(true);
    expect(isRestoreName("revert")).toBe(true);
    expect(isRestoreName("record")).toBe(false);
  });

  it("names the accessors that read or replace the installed hooks", () => {
    expect(isAccessorName("getHooks")).toBe(true);
    expect(isAccessorName("_setHooks")).toBe(true);
    expect(isAccessorName("current_hooks")).toBe(true);
    expect(isAccessorName("resetHooks")).toBe(true);
    expect(isAccessorName("installHooks")).toBe(true);
    expect(isAccessorName("createDefaultHooks")).toBe(false);
    expect(isAccessorName("getaway")).toBe(false);
    expect(isAccessorName("settingsFactory")).toBe(false);
    expect(isAccessorName("__")).toBe(false);
  });
});

describe("failureKindsOfName", () => {
  it("adds ssh beside a process or network failure, never beside a swap's", () => {
    expect([...failureKindsOfName("TimeoutError")].sort()).toEqual(["network", "process", "service", "ssh"]);
    expect([...failureKindsOfName("ECONNREFUSED")].sort()).toEqual(["network", "service", "ssh"]);
    expect([...failureKindsOfName("EACCES")]).toEqual(["file swap"]);
    expect([...failureKindsOfName("SIGKILL")].sort()).toEqual(["file swap", "process", "ssh"]);
    expect([...failureKindsOfName("OperationalError")]).toEqual(["service"]);
    expect([...failureKindsOfName("TypeError")]).toEqual([]);
  });
});
