import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { build } from "esbuild";
import { afterEach, describe, expect, it } from "vitest";

import { checkLift } from "../../scripts/lift-check.js";
import { UPSTREAMS } from "../../scripts/lift-manifest.js";
import type { LiftUpstream } from "../../scripts/lift-manifest.js";
import {
  LIFT_LOCK_FILE,
  checkLock,
  decodeLiftLock,
  encodeLiftLock,
  liftDigest,
  lockedSource,
  main,
  readLiftLock,
  requireRevision,
  requireSafePath,
} from "../../scripts/lift-lock.js";
import type { LiftEntry, LiftLock, UpstreamLock } from "../../scripts/lift-lock.js";
import { removeMade, tree } from "./_lift-fixtures.js";

afterEach(removeMade);

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const REVISION = "3b2b9a2ffcf0bb364169093e648b60826e41ea3e";
const FILE: LiftEntry = { path: "code/a.ts", source: "pkg/code/a.ts", start: null, sha256: liftDigest("alpha\n") };
const EXCERPT: LiftEntry = { path: "hook.ts", source: "pkg/hook.ts", start: "START", sha256: liftDigest("START\nbeta\n") };
const UPSTREAM: LiftUpstream = {
  name: "home",
  remote: "https://example.invalid/home.git",
  lifted: [{ home: "pkg", paths: ["code"] }],
  excerpts: [{ ours: "hook.ts", home: "pkg", theirs: "hook.ts", start: "START" }],
};
const PIN: UpstreamLock = { name: "home", remote: UPSTREAM.remote, revision: REVISION, entries: [FILE, EXCERPT] };
const LOCK: LiftLock = { upstreams: [PIN] };

/** A tree holding the fixture's lifted file and excerpt. */
async function fixture(): Promise<string> {
  return tree({ "code/a.ts": "alpha\n", "hook.ts": "OWN HEADER\nSTART\nbeta\n" });
}

/** The lock as parsed JSON, so a test can break one field of it. */
function lockValue(pin: Readonly<Record<string, unknown>>): unknown {
  return { upstreams: [{ ...PIN, ...pin }] };
}

describe("the lock codec", () => {
  it("round trips pins of whole files and excerpts", () => {
    const value: unknown = JSON.parse(encodeLiftLock(LOCK));
    expect(decodeLiftLock(value, [UPSTREAM])).toStrictEqual(LOCK);
    expect(encodeLiftLock(LOCK)).toBe(`${JSON.stringify(LOCK, null, 2)}\n`);
  });

  it("hashes the UTF-8 text as it stands", () => {
    expect(liftDigest("alpha\n")).toBe("b6a98d9ce9a2d9149288fa3df42d377c3e42737afdcdaf714e33c0a100b51060");
    expect(liftDigest("alpha\n")).not.toBe(liftDigest("beta\n"));
  });

  it("accepts only a full lowercase commit sha", () => {
    expect(requireRevision(REVISION, "r")).toBe(REVISION);
    for (const revision of ["HEAD", "main", "3b2b9a2", "A".repeat(40), "0".repeat(41)]) {
      expect(() => decodeLiftLock(lockValue({ revision }), [UPSTREAM])).toThrow(
        "LIFT_REVISION: lift-lock.upstreams[0].revision must be a full lowercase 40-character commit sha",
      );
    }
  });

  it("accepts only safe repository-relative paths", () => {
    expect(requireSafePath("src/a.ts", "p")).toBe("src/a.ts");
    for (const path of ["../escape", "/absolute", "code:a", "code a", "code/./a", "code/../a", ""]) {
      expect(() => decodeLiftLock(lockValue({ entries: [{ ...FILE, path }] }), [UPSTREAM])).toThrow(
        "LIFT_PATH: lift-lock.upstreams[0].entries[0].path must be a safe repository-relative path",
      );
    }
  });

  it("refuses a missing object, empty and duplicate inventories, and malformed entries", () => {
    expect(() => decodeLiftLock(null, [UPSTREAM])).toThrow("lift-lock must be an object");
    expect(() => decodeLiftLock(lockValue({ entries: [] }), [UPSTREAM])).toThrow("LIFT_EMPTY: lift-lock.upstreams[0] lists no lifted files");
    expect(() => decodeLiftLock(lockValue({ entries: [FILE, FILE] }), [UPSTREAM])).toThrow(
      "LIFT_DUPLICATE: lift-lock.upstreams[0] lists code/a.ts twice",
    );
    expect(() => decodeLiftLock(lockValue({ entries: [{ ...FILE, sha256: "bad" }] }), [UPSTREAM])).toThrow(
      "LIFT_ENTRY: lift-lock.upstreams[0].entries[0] has an empty excerpt marker or a malformed SHA-256",
    );
    expect(() => decodeLiftLock(lockValue({ entries: [{ ...EXCERPT, start: "" }] }), [UPSTREAM])).toThrow("LIFT_ENTRY");
  });

  it("refuses a lock whose upstreams are not the manifest's, by name, remote and order", () => {
    expect(() => decodeLiftLock(lockValue({ name: "other" }), [UPSTREAM])).toThrow(
      `LIFT_UPSTREAMS: the lock pins [other ${UPSTREAM.remote}] but the manifest lifts from [home ${UPSTREAM.remote}]`,
    );
    expect(() => decodeLiftLock(lockValue({ remote: "file:///elsewhere" }), [UPSTREAM])).toThrow("LIFT_UPSTREAMS");
    expect(() => decodeLiftLock(LOCK, [UPSTREAM, { ...UPSTREAM, name: "second" }])).toThrow("LIFT_UPSTREAMS");
  });
});

describe("the locked inventory", () => {
  it("verifies text through the shared comparison, with no git checkout", async () => {
    const root = await fixture();
    const source = await lockedSource(root, PIN, UPSTREAM);
    expect(await checkLift(root, source, UPSTREAM)).toStrictEqual({ checked: 2, failures: [] });
    expect(source.has(FILE.source)).toBe(true);
    expect(source.has("absent")).toBe(false);
    expect(source.matches(FILE.path, FILE.source, "alpha\n", null)).toBe(true);
    expect(source.matches("absent", FILE.source, "alpha\n", null)).toBe(false);
    expect(source.matches(FILE.path, "wrong-source", "alpha\n", null)).toBe(false);
    expect(source.matches(FILE.path, FILE.source, "alpha\n", "START")).toBe(false);
    expect(source.matches(FILE.path, FILE.source, "edited\n", null)).toBe(false);
    await writeFile(join(root, FILE.path), "edited\n");
    expect(await checkLift(root, source, UPSTREAM)).toStrictEqual({
      checked: 2,
      failures: ["code/a.ts: differs from home's committed pkg/code/a.ts; copy it again from there, or make the change there first"],
    });
  });

  it("refuses a file added to a lifted directory", async () => {
    const root = await fixture();
    await writeFile(join(root, "code/extra.ts"), "extra");
    await expect(lockedSource(root, PIN, UPSTREAM)).rejects.toThrow(
      "LIFT_INVENTORY: home has a missing, duplicate or changed mapping for code/extra.ts",
    );
  });

  it("refuses a pinned file that is gone or no longer declared", async () => {
    const root = await fixture();
    const gone: LiftEntry = { ...FILE, path: "code/deleted.ts", source: "pkg/code/deleted.ts" };
    await expect(lockedSource(root, { ...PIN, entries: [...PIN.entries, gone] }, UPSTREAM)).rejects.toThrow(
      "LIFT_INVENTORY: home pins files absent here or no longer declared: code/deleted.ts",
    );
    await expect(lockedSource(root, PIN, { ...UPSTREAM, lifted: [] })).rejects.toThrow(
      "LIFT_INVENTORY: home pins files absent here or no longer declared: code/a.ts",
    );
  });

  it("refuses a changed home, a changed excerpt marker and a declaration listed twice", async () => {
    const root = await fixture();
    await expect(lockedSource(root, PIN, { ...UPSTREAM, lifted: [{ home: "other", paths: ["code"] }] })).rejects.toThrow("LIFT_INVENTORY");
    await expect(lockedSource(root, PIN, {
      ...UPSTREAM,
      excerpts: [{ ours: "hook.ts", home: "pkg", theirs: "hook.ts", start: "OTHER" }],
    })).rejects.toThrow("LIFT_INVENTORY");
    await expect(lockedSource(root, PIN, { ...UPSTREAM, lifted: [...UPSTREAM.lifted, ...UPSTREAM.lifted] })).rejects.toThrow("LIFT_INVENTORY");
  });

  it("checks every upstream against its own pin, and refuses an upstream with none", async () => {
    const root = await fixture();
    const reports = await checkLock(root, LOCK, [UPSTREAM]);
    expect([...reports.entries()]).toStrictEqual([["home", { checked: 2, failures: [] }]]);
    await expect(checkLock(root, { upstreams: [] }, [UPSTREAM])).rejects.toThrow("LIFT_UPSTREAMS: the lock has no pin for home");
  });

  it("reads the committed lock, and fails closed when there is none", async () => {
    const root = await fixture();
    await expect(readLiftLock(root, [UPSTREAM])).rejects.toThrow("ENOENT");
    await writeFile(join(root, LIFT_LOCK_FILE), encodeLiftLock(LOCK));
    expect(await readLiftLock(root, [UPSTREAM])).toStrictEqual(LOCK);
  });
});

describe("this repository", () => {
  it("verifies its committed lock against both upstreams, as make lint does", async () => {
    expect(await main(REPO_ROOT)).toBe(0);
  });

  it("runs the bundled gate in an isolated export with no git on the path", async () => {
    const root = await tree({});
    const lock = await readLiftLock(REPO_ROOT, UPSTREAMS);
    for (const pin of lock.upstreams) {
      for (const entry of pin.entries) {
        const target = join(root, entry.path);
        await mkdir(dirname(target), { recursive: true });
        await copyFile(join(REPO_ROOT, entry.path), target);
      }
    }
    await writeFile(join(root, LIFT_LOCK_FILE), encodeLiftLock(lock));
    const bundle = join(root, "verify.mjs");
    await build({ entryPoints: [join(REPO_ROOT, "scripts/lift-lock.ts")], outfile: bundle, bundle: true, platform: "node", format: "esm" });
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", "const m = await import('./verify.mjs'); process.exitCode = await m.main(process.cwd());"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: "", Path: "" },
    });
    const counts = lock.upstreams.map((pin) => `${String(pin.entries.length)} from ${pin.name}`).join(", ");
    expect(output.trim()).toBe(`lift check: ${counts} lifted file(s) match their pinned upstream source`);
  }, 60_000);

  it("runs the offline gate from make lint, before any refresh", async () => {
    const recipe = await readFile(join(REPO_ROOT, "Makefile"), "utf8");
    expect(recipe).toContain("$(call run-script,lift-lock)");
    expect(recipe.indexOf("\nlint:\n")).toBeLessThan(recipe.indexOf("\nlift-refresh:\n"));
  });
});
