import type {} from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";

/** Drive trusted input in the actual tester iframe, so pointer capture is real. */
export const cameraPointer: BrowserCommand<[phase: "down" | "move" | "up", x: number, y: number]> = async (context, phase, x, y) => {
  const frame = await context.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox().finally(() => element.dispose());
  if (box === null) throw new Error("CAMERA_TEST_FRAME: tester iframe has no layout");
  await context.page.mouse.move(box.x + x, box.y + y);
  if (phase === "down") await context.page.mouse.down();
  if (phase === "up") await context.page.mouse.up();
};


declare module "vitest/browser" {
  interface BrowserCommands {
    cameraPointer(phase: "down" | "move" | "up", x: number, y: number): Promise<void>;
  }
}
