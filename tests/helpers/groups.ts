import { vi } from "vitest";
import type { Groups } from "../../src/renderer/window/groups.js";

/** Your groups as the window has them, none unless said, and each thing it asks of main a spy that main has done. */
export const groupsWith = (over: Partial<Groups> = {}): Groups => ({
  list: [],
  naming: null,
  asked: { current: false },
  make: vi.fn(),
  onNaming: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  order: vi.fn(async () => true),
  put: vi.fn(async () => true),
  ...over,
});
