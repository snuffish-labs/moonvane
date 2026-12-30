// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCoordinatorTab } from "../../../src/renderer/coordinator/coordinator-tab.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";

afterEach(cleanup);

it("goes to the conversation as a start begins, asks or fails, and lets you look at another tab meanwhile", () => {
  const go = vi.fn();
  type Start = Partial<Pick<SessionSnapshot, "starting" | "covered" | "card">>;
  const { rerender } = renderHook(
    (start: Start) => useCoordinatorTab({ info: { id: "b" }, ...start } as SessionSnapshot, { tab: "Rules" }, go, true),
    { initialProps: {} },
  );
  expect(go).not.toHaveBeenCalled();
  const conversation = { view: "session", id: "b", page: { tab: "Conversation" } };
  const settings = { files: [], hooks: [], mcpServers: [], unreadable: [] };
  const steps: Start[] = [
    { starting: true },
    { card: { id: "t", kind: "trust", cwd: "/r", settings } },
    { starting: true, covered: true },
  ];
  for (const step of steps) {
    rerender(step);
    expect(go).toHaveBeenCalledExactlyOnceWith(conversation);
    go.mockClear();
    rerender({ ...step });
    expect(go).not.toHaveBeenCalled();
  }
});
