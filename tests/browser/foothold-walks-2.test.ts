import { describe, test } from "vitest";
import { footholdWalk } from "./foothold-walks.js";

describe("the autopilot", () => {
  test.each([-1, -1.25, -1.5, -1.75, -2])("begun %f s later walks four minutes of its own with no leg in the ground and few forced steps", footholdWalk);
});
