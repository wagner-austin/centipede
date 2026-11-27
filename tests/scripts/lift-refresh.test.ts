import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { LIFT_LOCK_FILE, encodeLiftLock, liftDigest, lockedSource } from "../../scripts/lift-lock.js";
import { acquireLiftLock, acquireUpstreamLock, main, parseRevisions } from "../../scripts/lift-refresh.js";
import {
  HOOKS_OURS,
  OUR_FILES,
  UPSTREAM_FILES,
  fixtureUpstream,
  git,
  published,
  removeMade,
  tree,
  writeTree,
} from "./_lift-fixtures.js";

afterEach(removeMade);

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

describe("parseRevisions", () => {
  const upstreams = [fixtureUpstream("mcps", "unused"), fixtureUpstream("slime", "unused")];

  it("reads one revision per upstream", () => {
    expect([...parseRevisions(`mcps=${SHA_A}, slime=${SHA_B}`, upstreams).entries()]).toStrictEqual([
      ["mcps", SHA_A],
      ["slime", SHA_B],
    ]);
  });

  it("refuses a malformed pair, an unknown or repeated name, and an upstream left out", () => {
    expect(() => parseRevisions(SHA_A, upstreams)).toThrow(`LIFT_REVISIONS: "${SHA_A}" is not name=sha`);
    expect(() => parseRevisions(`other=${SHA_A},mcps=${SHA_A},slime=${SHA_B}`, upstreams)).toThrow(
      `LIFT_REVISIONS: "other=${SHA_A}" names an unknown or repeated upstream; expected each of mcps, slime once`,
    );
    expect(() => parseRevisions(`mcps=${SHA_A},mcps=${SHA_B}`, upstreams)).toThrow("names an unknown or repeated upstream");
    expect(() => parseRevisions(`mcps=${SHA_A}`, upstreams)).toThrow("LIFT_REVISIONS: no revision named for slime");
  });

  it("refuses a mutable reference in place of a sha", () => {
    expect(() => parseRevisions(`mcps=HEAD,slime=${SHA_B}`, upstreams)).toThrow("LIFT_REVISION: REVISIONS.mcps");
  });
});

describe("acquireUpstreamLock", () => {
  it("fetches the exact published revision and pins verified digests of files and excerpts", async () => {
    const home = await published(UPSTREAM_FILES);
    const ours = await tree(OUR_FILES);
    await writeTree(home.working, { "pkg/src/lifted/a.ts": "UNPUBLISHED EDIT\n" });
    const upstream = fixtureUpstream("home", home.remote);
    const pin = await acquireUpstreamLock(ours, upstream, home.revision);
    expect(pin).toStrictEqual({
      name: "home",
      remote: home.remote,
      revision: home.revision,
      entries: [
        { path: "RULES.md", source: "RULES.md", start: null, sha256: liftDigest("# rules\n") },
        { path: "src/hooks.ts", source: "pkg/src/hooks.ts", start: "/**\n * Build it", sha256: liftDigest(HOOKS_OURS.slice(HOOKS_OURS.indexOf("/**"))) },
        { path: "src/lifted/a.ts", source: "pkg/src/lifted/a.ts", start: null, sha256: liftDigest("export const a = 1;\n") },
        { path: "src/lifted/deep/b.ts", source: "pkg/src/lifted/deep/b.ts", start: null, sha256: liftDigest("export const b = 2;\n") },
        { path: "top.css", source: "pkg/top.css", start: null, sha256: liftDigest("body{}\n") },
      ],
    });
    const source = await lockedSource(ours, pin, upstream);
    expect(source.matches("top.css", "pkg/top.css", "body{}\n", null)).toBe(true);
  }, 60_000);

  it("refuses local drift and names the file", async () => {
    const home = await published(UPSTREAM_FILES);
    const ours = await tree({ ...OUR_FILES, "top.css": "DRIFT\n" });
    await expect(acquireUpstreamLock(ours, fixtureUpstream("home", home.remote), home.revision)).rejects.toThrow(
      "LIFT_UPSTREAM_DRIFT: home:\ntop.css: differs from home's committed pkg/top.css",
    );
  }, 60_000);

  it("refuses a commit the remote never published, even though a local checkout holds it", async () => {
    const home = await published(UPSTREAM_FILES);
    const ours = await tree(OUR_FILES);
    await writeTree(home.working, { "pkg/top.css": "new commit\n" });
    git(home.working, "add", ".");
    git(home.working, "commit", "--quiet", "-m", "not published");
    const unpublished = git(home.working, "rev-parse", "HEAD");
    await expect(acquireUpstreamLock(ours, fixtureUpstream("home", home.remote), unpublished)).rejects.toThrow(/not our ref|couldn't find remote ref|upload-pack/);
  }, 60_000);
});

describe("acquireLiftLock and main", () => {
  it("pins every upstream in order and writes the lock only after all verify", async () => {
    const first = await published(UPSTREAM_FILES);
    const second = await published(UPSTREAM_FILES);
    const ours = await tree(OUR_FILES);
    const upstreams = [fixtureUpstream("first", first.remote), fixtureUpstream("second", second.remote)];
    const lock = await acquireLiftLock(ours, upstreams, new Map([["first", first.revision], ["second", second.revision]]));
    expect(lock.upstreams.map((pin) => [pin.name, pin.revision])).toStrictEqual([
      ["first", first.revision],
      ["second", second.revision],
    ]);
    expect(await main(ours, `first=${first.revision},second=${second.revision}`, upstreams)).toBe(0);
    expect(await readFile(join(ours, LIFT_LOCK_FILE), "utf8")).toBe(encodeLiftLock(lock));
  }, 60_000);

  it("refuses an upstream with no revision in the map", async () => {
    const ours = await tree(OUR_FILES);
    await expect(acquireLiftLock(ours, [fixtureUpstream("first", "unused")], new Map())).rejects.toThrow(
      "LIFT_REVISIONS: no revision named for first",
    );
  });

  it("leaves the previous lock untouched when any upstream fails", async () => {
    const home = await published(UPSTREAM_FILES);
    const ours = await tree({ ...OUR_FILES, "RULES.md": "DRIFT\n" });
    await writeFile(join(ours, LIFT_LOCK_FILE), "previous lock\n");
    await expect(main(ours, `home=${home.revision}`, [fixtureUpstream("home", home.remote)])).rejects.toThrow("LIFT_UPSTREAM_DRIFT");
    expect(await readFile(join(ours, LIFT_LOCK_FILE), "utf8")).toBe("previous lock\n");
  }, 60_000);
});
