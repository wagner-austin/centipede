// Writes a steps file for script.mjs: drive straight along +z from the start, then hold a fixed
// side-on camera on a world point and capture `n` frames `every` sim frames apart.
// usage: node gaitjson.mjs <out.json> <stickY> <warmFrames> <n> <every> <x> <z> [az] [el] [dist] [dash]
import { writeFileSync } from "node:fs";

const [out, stickY, warm, n, every, x, z, az = 1.5708, el = 0.32, dist = 1.9, dash = 0] = process.argv.slice(2);
const steps = [["auto", false], ["view", "overview", Math.PI, 0.4, 5], ["stick", 0, Number(stickY)]];
if (Number(dash)) steps.push(["hold", "dash", true]);
steps.push(["step", Number(warm)]);
for (let k = 0; k < Number(n); k++) {
  steps.push(["lookAt", Number(x), 0.12, Number(z), Number(az), Number(el), Number(dist)], ["shot", `g${k}`]);
  steps.push(["view", "overview", Math.PI, 0.4, 5], ["step", Number(every)]);
}
steps.push(["stats"]);
writeFileSync(out, JSON.stringify(steps));
