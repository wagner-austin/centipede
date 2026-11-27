import { expect, test } from "vitest";
import { bladeGeometry } from "../../src/client/grass-blade.js";

test("a blade is a five-triangle strip with a metre-wide root and one curved tip", () => {
  const blade = bladeGeometry();
  const positions = blade.getAttribute("position");
  const indices = blade.getIndex();
  if (indices === null) throw new Error("BLADE_INDEX_MISSING: the strip must share its row vertices");
  expect(positions.count).toBe(7);
  expect(indices.count).toBe(15);
  expect([positions.getX(0), positions.getY(0), positions.getZ(0)]).toEqual([-0.5, 0, 0]);
  expect([positions.getX(1), positions.getY(1), positions.getZ(1)]).toEqual([0.5, 0, 0]);
  expect(positions.getX(6)).toBe(0);
  expect(positions.getY(6)).toBe(1);
  expect(positions.getZ(6)).toBeCloseTo(0.18);
  expect(positions.getZ(2)).toBeCloseTo(0.0288);
  expect(positions.getZ(4)).toBeCloseTo(0.10125);
  // Every triangle faces forward and has area; the tapered strip has no reversed or collapsed face.
  let area = 0;
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
    const twiceArea = (positions.getX(b) - positions.getX(a)) * (positions.getY(c) - positions.getY(a))
      - (positions.getY(b) - positions.getY(a)) * (positions.getX(c) - positions.getX(a));
    expect(twiceArea).toBeGreaterThan(0);
    area += twiceArea / 2;
  }
  expect(area).toBeCloseTo(0.65);
  blade.dispose();
});
