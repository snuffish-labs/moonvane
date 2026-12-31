import { vi } from "vitest";
import type { RowActions } from "../../src/renderer/window/row-menu.js";

/** A session row menu's actions, each one a spy, for a test that renders the window. */
export const rowActions = (over: Partial<RowActions> = {}): RowActions => ({
  newIn: vi.fn(),
  rename: vi.fn(),
  diffSince: vi.fn(),
  reviewClash: vi.fn(),
  markDone: vi.fn(),
  handOff: vi.fn(),
  runPlan: vi.fn(),
  backToCli: vi.fn(),
  archive: vi.fn(),
  clear: vi.fn(),
  openCloud: vi.fn(),
  bringHome: vi.fn(),
  landOn: vi.fn(),
  pickTarget: vi.fn(),
  pin: vi.fn(),
  putIn: vi.fn(),
  newGroup: vi.fn(),
  ...over,
});
