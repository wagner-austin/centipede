/**
 * Every basename table a rule builds is recorded as it is built, so the
 * table of record is the one the regex was made from (board task 2b1e55de
 * lifted the case that resolves every recorded table against the tree to
 * repo-contracts, so this package holds the recording itself).
 */

import { describe, expect, it } from "vitest";
import {
  BasenameIntent,
  buildAllowedBasenamesRegex,
  recordedBasenameTables,
} from "../../src/guard/allowlists.js";

describe("buildAllowedBasenamesRegex", () => {
  it("matches a listed basename at a path's tail and records the table it was built from", () => {
    const names = ["probe.fixture.ts", "other.ts"];
    const regex = buildAllowedBasenamesRegex(names, BasenameIntent.Role, "allowlists-test");

    expect(regex.test("pkg/tests/probe.fixture.ts")).toBe(true);
    expect(regex.test("pkg\\tests\\other.ts")).toBe(true);
    expect(regex.test("pkg/tests/probeXfixture.ts")).toBe(false);
    expect(recordedBasenameTables()).toContainEqual({ names, intent: BasenameIntent.Role, owner: "allowlists-test" });
  });
});
