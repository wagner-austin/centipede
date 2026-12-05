/**
 * The fixed routes: named starts the page takes from its address (`?route=<name>`), the autopilot then
 * walking on from there, so screenshots and the phone's frame times are taken in the same places every
 * time. Each start was chosen in the world drawn from WORLD_SEED and is held clear of every tree's
 * full extent, boulder and stone by the browser test of routes; with no route named the game starts
 * at its own start, the origin.
 */
import { ORIGIN_START, type StartPose } from "./start.js";

/**
 * Chosen with the sapling-scale scanned trees (docs/plans/trees.md, revision 5). Open floor: the
 * point of a 10-unit grid over the world farthest outside every trunk's footprint (356 units clear,
 * beyond LOAD_MARGIN). Foot: facing the start tree's bark 5 units off it, the bark filling the view.
 * Between: on the perpendicular bisector of the two nearest trees (380 units apart), 60 units off
 * the line joining them and heading for it, both inside the load margin. Crossing: on the chunk edge
 * z = 50, the tenth of a unit between x 20 and 60 nearest 20 units off the start tree's bark,
 * heading along the bark (square to the way from it) toward -z, to the thousandth of a radian, so it
 * walks beside the bark across chunk edges.
 */
export const ROUTES: ReadonlyMap<string, StartPose> = new Map([
  ["open", { x: 240, z: -250, heading: 0 }],
  ["foot", { x: 5.7, z: 71.6, heading: -2.952 }],
  ["between", { x: 740.6, z: 911.2, heading: 0.085 }],
  ["crossing", { x: 36.2, z: 50, heading: 3.22 }],
]);

/**
 * The start a page address asks for.
 *
 * Args:
 *   search (string): the address's query, as `location.search` gives it.
 *
 * Returns:
 *   StartPose: the named route's start, or ORIGIN_START when no route is named.
 *
 * Raises:
 *   Error: ROUTE_UNKNOWN when the address names a route that does not exist.
 */
export function routeStart(search: string): StartPose {
  const name = new URLSearchParams(search).get("route");
  if (name === null) return ORIGIN_START;
  const start = ROUTES.get(name);
  if (start === undefined) throw new Error(`ROUTE_UNKNOWN: no route named "${name}"; the routes are ${[...ROUTES.keys()].join(", ")}`);
  return start;
}
