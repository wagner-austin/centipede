/**
 * A loopback port nothing listens on, for a case reading the failure a real
 * fetch throws without a request leaving the machine (board task 4c08560c:
 * the check refuses every host off the loopback).
 */

import { createServer } from "node:net";

/**
 * A loopback port nothing listens on: bound, read, and released.
 *
 * Returns:
 *   The port.
 */
export async function closedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  if (address === null || typeof address === "string") throw new Error("the probe has no port");
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return address.port;
}
