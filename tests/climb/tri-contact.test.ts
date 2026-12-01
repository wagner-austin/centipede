/**
 * tri-contact.ts's pairwise test, on pairs worked by hand against the unit triangle in the plane z = 0
 * (corners (0,0,0), (1,0,0), (0,1,0)), and as a property over generated pairs sharing no corner,
 * against a simpler reference: two triangles in general position meet exactly when some edge of one
 * passes through the other (Moller, "A fast triangle-triangle intersection test", 1997, section 2).
 */
import { describe, expect, test } from "vitest";
import { seededRandom } from "../../src/world/random.js";
import { Contact, contact, type P3, type Tri3 } from "./tri-contact.js";

const p = (x: number, y: number, z: number): P3 => ({ x, y, z });
const tri = (a: P3, b: P3, c: P3): Tri3 => [a, b, c];
const UNIT = tri(p(0, 0, 0), p(1, 0, 0), p(0, 1, 0));

describe("two triangles sharing no corner", () => {
  test.each([
    ["the unit triangle lifted 1 off its plane", tri(p(0, 0, 1), p(1, 0, 1), p(0, 1, 1)), Contact.Apart],
    ["one in the plane x = 0.25 whose crossing, y 0.1 to 0.3, lies inside it", tri(p(0.25, 0.1, -1), p(0.25, 0.1, 1), p(0.25, 0.3, 0)), Contact.Crossing],
    ["one in that plane whose crossing, y 2 to 3, lies beyond its hypotenuse", tri(p(0.25, 2, -1), p(0.25, 2, 1), p(0.25, 3, 0)), Contact.Apart],
    ["one whose corner (0.25, 0.25, 0) rests on its face", tri(p(0.25, 0.25, 0), p(0.25, 0.25, 1), p(0.5, 0.25, 1)), Contact.Crossing],
    ["a coplanar one beyond it, past x + y = 1", tri(p(2, 2, 0), p(3, 2, 0), p(2, 3, 0)), Contact.Apart],
    ["a coplanar one inside it", tri(p(0.1, 0.1, 0), p(0.6, 0.1, 0), p(0.1, 0.6, 0)), Contact.Crossing],
  ])("against %s: %s", (_, other, want) => {
    expect(contact(UNIT, other)).toBe(want);
    expect(contact(other, UNIT)).toBe(want);
  });
});

describe("two triangles sharing corners", () => {
  test.each([
    ["the same three corners", tri(p(1, 0, 0), p(0, 1, 0), p(0, 0, 0)), Contact.Crossing],
    ["the edge (0,0,0)-(1,0,0), hinged up into z", tri(p(1, 0, 0), p(0, 0, 0), p(0, 0, 1)), Contact.Shared],
    ["that edge, folded flat back over it to (0.5, 0.5, 0)", tri(p(1, 0, 0), p(0, 0, 0), p(0.5, 0.5, 0)), Contact.Crossing],
    ["that edge, flat on its far side to (0.5, -0.5, 0)", tri(p(1, 0, 0), p(0, 0, 0), p(0.5, -0.5, 0)), Contact.Shared],
    ["the corner (0,0,0), leaning away into the far octant", tri(p(0, 0, 0), p(-1, 0, 1), p(0, -1, 1)), Contact.Shared],
    ["that corner, standing in the plane x = y through its face to (0.5, 0.5, 0)", tri(p(0, 0, 0), p(0.5, 0.5, 1), p(0.5, 0.5, -1)), Contact.Crossing],
    ["that corner, coplanar in the opposite quarter", tri(p(0, 0, 0), p(-1, 0, 0), p(0, -1, 0)), Contact.Shared],
    ["that corner, coplanar between 45 and 79 degrees, inside its quarter", tri(p(0, 0, 0), p(1, 1, 0), p(0.2, 1, 0)), Contact.Crossing],
    // wound counter-clockwise from +z and measured from its own 190-degree edge, the unit quarter lies
    // across the half turn from it, so the overlap from 80 to 90 degrees is found only a whole turn round
    [
      "that corner, coplanar from 190 round to 80 degrees, overlapping its quarter from 80 to 90",
      tri(p(Math.cos((190 * Math.PI) / 180), Math.sin((190 * Math.PI) / 180), 0), p(0, 0, 0), p(Math.cos((80 * Math.PI) / 180), Math.sin((80 * Math.PI) / 180), 0)),
      Contact.Crossing,
    ],
    [
      "that corner, coplanar from 190 round to 100 degrees, clear of its quarter",
      tri(p(Math.cos((190 * Math.PI) / 180), Math.sin((190 * Math.PI) / 180), 0), p(0, 0, 0), p(Math.cos((100 * Math.PI) / 180), Math.sin((100 * Math.PI) / 180), 0)),
      Contact.Shared,
    ],
  ])("against %s: %s", (_, other, want) => {
    expect(contact(UNIT, other)).toBe(want);
    expect(contact(other, UNIT)).toBe(want);
  });
});

/** Whether segment ab passes through triangle t (Moller-Trumbore, both ends included). */
function segmentHits(a: P3, b: P3, t: Tri3): boolean {
  const e1 = p(t[1].x - t[0].x, t[1].y - t[0].y, t[1].z - t[0].z), e2 = p(t[2].x - t[0].x, t[2].y - t[0].y, t[2].z - t[0].z);
  const d = p(b.x - a.x, b.y - a.y, b.z - a.z);
  const h = p(d.y * e2.z - d.z * e2.y, d.z * e2.x - d.x * e2.z, d.x * e2.y - d.y * e2.x), det = e1.x * h.x + e1.y * h.y + e1.z * h.z;
  const s = p(a.x - t[0].x, a.y - t[0].y, a.z - t[0].z), u = (s.x * h.x + s.y * h.y + s.z * h.z) / det;
  const q = p(s.y * e1.z - s.z * e1.y, s.z * e1.x - s.x * e1.z, s.x * e1.y - s.y * e1.x), v = (d.x * q.x + d.y * q.y + d.z * q.z) / det;
  const w = (e2.x * q.x + e2.y * q.y + e2.z * q.z) / det;
  return u >= 0 && v >= 0 && u + v <= 1 && w >= 0 && w <= 1;
}

describe("as a property over 4000 generated pairs sharing no corner", () => {
  test("a pair crosses exactly when some edge of one passes through the other", () => {
    const rng = seededRandom(389), q = (): P3 => p(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    let crossing = 0;
    for (let k = 0; k < 4000; k++) {
      const a = tri(q(), q(), q()), b = tri(q(), q(), q());
      const edges = (t: Tri3): [P3, P3][] => [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]];
      const want = edges(a).some(([s, e]) => segmentHits(s, e, b)) || edges(b).some(([s, e]) => segmentHits(s, e, a));
      expect(contact(a, b), `pair ${String(k)}`).toBe(want ? Contact.Crossing : Contact.Apart);
      if (want) crossing++;
    }
    // both answers are well represented, so the property is not met by one answer alone
    expect(crossing).toBeGreaterThan(400);
    expect(crossing).toBeLessThan(3600);
  });
});
