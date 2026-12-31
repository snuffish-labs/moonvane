// The server's end of MoonVane's line: SSH runs this, and what MoonVane and the session host say to each other goes
// through it.

import type { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { comeTo } from "./words.js";

/** Where systemd opens the socket for MoonVane. */
export const LINE_SOCKET = "/run/moonvane/line";

/** Joins MoonVane to the host until either goes. */
export async function bridge(socket: string, input: Readable, output: Writable): Promise<void> {
  const line = await comeTo(socket);
  // Either way that ends, the other has nobody left to speak to.
  await Promise.race([pipeline(input, line), pipeline(line, output)]);
  line.destroy();
  input.destroy();
}
