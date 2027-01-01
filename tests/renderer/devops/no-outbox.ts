import { vi } from "vitest";
import type { PipelinesRead } from "../../../src/renderer/devops/pipelines/usePipelines.js";
import type { OutboxBridge } from "../../../src/shared/ipc.js";

/** Nothing waits to go out: what the view asks main, and what an item's page gets. */
export const NOTHING_WAITS: OutboxBridge = { onChange: () => () => {}, drop: vi.fn(), send: vi.fn() };
export const ONLINE = {
  ...{ outbox: { waiting: [], list: vi.fn(), sheet: null }, offline: false, refused: false },
  ...{ builds: [], onFix: vi.fn(), thread: null, onSetAside: vi.fn(), onTitle: vi.fn(), onSent: vi.fn() },
};

const fine = { error: null, signInRefused: false, offline: false, next: null } as const;
/** No pipeline has run, in the one place that is signed in. */
export const NOTHING_RAN: PipelinesRead = {
  bridge: {
    runs: vi.fn(),
    jobs: vi.fn(),
    log: vi.fn(),
    explain: vi.fn(),
    rerun: vi.fn(),
    cancel: vi.fn(),
    definitions: vi.fn(),
    trigger: vi.fn(),
  },
  runs: { state: "synced", at: "2026-12-22T12:00:00Z", items: [], failures: [], ...fine },
  ...{ reads: 1, readNow: vi.fn() },
};
