import { vi } from "vitest";
import type { OutboxBridge } from "../../../src/shared/ipc.js";

/** Nothing waits to go out: what the view asks main, and what an item's page gets. */
export const NOTHING_WAITS: OutboxBridge = { onChange: () => () => {}, drop: vi.fn(), send: vi.fn() };
export const ONLINE = {
  ...{ outbox: { waiting: [], list: vi.fn(), sheet: null }, offline: false, refused: false },
  ...{ builds: [], onFix: vi.fn(), thread: null, onSetAside: vi.fn(), onTitle: vi.fn(), onSent: vi.fn() },
};
