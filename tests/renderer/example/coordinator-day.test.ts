import { expect, it, vi } from "vitest";

it("keeps the boards' times on one day when midnight passes after the data was made", async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 23, 56) });
  try {
    const { clockAt } = await import("../../../src/renderer/example/coordinator-data.js");
    vi.setSystemTime(new Date(2026, 11, 28, 0, 1));
    expect(new Date(clockAt(8, 41))).toEqual(new Date(2026, 11, 27, 8, 41));
  } finally {
    vi.useRealTimers();
  }
});
