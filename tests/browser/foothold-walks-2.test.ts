import { describe, test } from "vitest";
import { footholdWalk } from "./foothold-walks.js";

describe("the autopilot", () => {
  test.each([-0.75, -1, -1.25])("begun %f s later walks four minutes of its own with no leg in the ground and few forced steps", footholdWalk);
});
