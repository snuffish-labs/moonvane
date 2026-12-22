// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSyncOnline } from "../../../src/renderer/pulls/use-sync-online.js";

afterEach(cleanup);

it("syncs when the network is back, only after a sync without one", () => {
  const syncNow = vi.fn();
  const back = () => window.dispatchEvent(new Event("online"));
  const failed = { state: "failed", error: "503" } as const;
  const { rerender } = renderHook(({ offline }) => useSyncOnline({ ...failed, offline }, syncNow), {
    initialProps: { offline: false },
  });
  back();
  expect(syncNow).not.toHaveBeenCalled();
  rerender({ offline: true });
  back();
  expect(syncNow).toHaveBeenCalledOnce();
});
