import { PerspectiveCamera, Vector3 } from "three";
import { OrbitCam } from "../src/camera.ts";
import { HeldKeys, Haptics, Stick, wireButton, wireKeys, wireStick } from "../src/controls.ts";
import { find } from "../src/dom.ts";

const held = new HeldKeys();
const stick = new Stick();
let dash = false;
const camera = new PerspectiveCamera(42, 860 / 412, 0.03, 160);
const orbit = new OrbitCam(camera, find(document, "#view", HTMLElement), () => {});
const output = find(document, "#state", HTMLOutputElement);
wireKeys(window, held);
wireStick(find(document, "#stick", HTMLElement), find(document, "#knob", HTMLElement), stick, () => {});
wireButton(find(document, "#dash", HTMLButtonElement), new Haptics(() => false), () => { dash = true; }, () => { dash = false; });
function report(): void {
  orbit.update(1 / 60, new Vector3());
  output.value = JSON.stringify({ dash, stick: stick.active, w: held.has("w"), space: held.has(" "), az: orbit.az, dist: orbit.dist, actualDistance: camera.position.length() });
  output.dataset.distance = String(camera.position.length());
  requestAnimationFrame(report);
}
report();
