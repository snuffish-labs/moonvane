// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import { OldBuildStrip } from "../../../src/renderer/window/OldBuildStrip.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const one = (title: string, ring: string, info: object = { oldBuild: true }) =>
  ({ ring, info: { id: title, cwd: "/work/shop", title, state: "running", ...info } }) as SessionSnapshot;
const strip = (...sessions: SessionSnapshot[]) => {
  const notice = vi.fn();
  render(<OldBuildStrip sessions={sessions} notice={notice} />);
  return notice;
};

it("counts the sessions that still finish in the build you left, and names them", () => {
  strip(one("Cart total", "working"), one("Refund emails", "working", {}), one("Docs", "idle"));
  expect(screen.getByRole("status").textContent).toContain(
    "1 of 3 sessions still finishes its turn in the build you left. Cart total moves here when it is done.",
  );
  cleanup();
  strip(one("Cart total", "working"), one("Refund emails", "waiting"));
  expect(screen.getByRole("status").textContent).toContain(
    "Cart total and Refund emails move here when they are done.",
  );
});

it("isn't there for sessions that are about to move by themselves", () => {
  strip(one("Cart total", "idle"), one("Docs", "working", { oldBuild: true, state: "starting" }));
  expect(screen.queryByRole("status")).toBeNull();
});

it("moves them at once, and can be pressed again when that failed or one stayed", async () => {
  const moveNow = vi.fn().mockRejectedValueOnce(new Error("no way"));
  vi.stubGlobal("moonvane", { moveNow });
  const notice = strip(one("Cart total", "working"));
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Stop and move now" });
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  await vi.waitFor(() => expect(notice).toHaveBeenCalledWith("Couldn't move the sessions to this build: no way"));
  expect(button.disabled).toBe(false);
});
