/**
 * The fixed routes read from a page address (src/routes.ts): each route's start by its name, the game's
 * own start when none is named, and an unknown name refused by name. Where the routes stand among the
 * seeded trees is tests/route-places.test.ts's.
 */
import { describe, expect, test } from "vitest";
import { ROUTES, routeStart } from "../src/routes.js";
import { ORIGIN_START } from "../src/start.js";

describe("the routes", () => {
  test("are the four the plan names, each read from the address", () => {
    // the values of docs/plans/trees.md's route table, revision 5
    expect([...ROUTES.keys()]).toStrictEqual(["open", "foot", "between", "crossing"]);
    expect(routeStart("?route=open")).toStrictEqual({ x: 240, z: -250, heading: 0 });
    expect(routeStart("?fps&route=foot")).toStrictEqual({ x: 5.7, z: 71.6, heading: -2.952 });
    expect(routeStart("?route=between")).toStrictEqual({ x: 740.6, z: 911.2, heading: 0.085 });
    expect(routeStart("?route=crossing&fps")).toStrictEqual({ x: 36.2, z: 50, heading: 3.22 });
  });

  test("give the game's own start when none is named", () => {
    expect(routeStart("")).toBe(ORIGIN_START);
    expect(routeStart("?fps")).toBe(ORIGIN_START);
  });

  test("refuse a name that is not one, saying which are", () => {
    expect(() => routeStart("?route=moon")).toThrow('ROUTE_UNKNOWN: no route named "moon"; the routes are open, foot, between, crossing');
  });
});
