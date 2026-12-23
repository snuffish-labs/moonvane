import { vi } from "vitest";

// Many tests wait for real git processes, which take longer than vi.waitFor's own second on a busy CI machine.
const { waitFor } = vi;
vi.waitFor = (check, options) =>
  waitFor(check, typeof options === "number" ? options : { timeout: 15_000, ...options });
