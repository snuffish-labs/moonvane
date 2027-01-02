// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { elapsed, Starting, StartingLine } from "../../../src/renderer/window/Starting.js";

afterEach(cleanup);

const start = {
  name: "shop-web",
  failed: false,
  ready: false,
  connected: true,
  projectSettings: null,
  context: "/Users/snuffish/work/shop-web · new session",
  error: null,
  sessionKey: "t1",
  retry: vi.fn(async () => undefined),
};

/** Each check's state and text, in order. */
const checks = () =>
  within(screen.getByRole("list", { name: "Start checks" }))
    .getAllByRole("listitem")
    .map((li) => `${li.getAttribute("data-state")} ${li.querySelector(".kd-starting-check")?.textContent}`);

describe("a session's starting state", () => {
  it("names the session and its folder, with the Spark at work", () => {
    const { container } = render(<Starting {...start} />);
    expect(screen.getByRole("heading", { name: "shop-web" })).toBeTruthy();
    expect(screen.getByText("~/work/shop-web · new session")).toBeTruthy();
    expect(container.querySelector(".kd-spark")?.getAttribute("data-spinner")).toBe("working");
    expect(container.textContent).not.toMatch(/Visual Companion|vc|CLI/);
  });

  it("ticks each check as the start passes it", () => {
    const { rerender } = render(<Starting {...start} />);
    expect(checks()).toEqual([
      "done Session started",
      "now Checking this folder's project settings",
      "todo Starting Claude Code and checking your subscription",
      "todo Ready for your messages",
    ]);
    rerender(<Starting {...start} projectSettings={false} />);
    expect(checks().slice(1, 3)).toEqual([
      "done Using your user settings only",
      "now Starting Claude Code and checking your subscription",
    ]);
    rerender(<Starting {...start} projectSettings ready />);
    expect(checks()).toEqual([
      "done Session started",
      "done Loaded this folder's project settings",
      "done Claude Code runs on your subscription",
      "done Ready for your messages",
    ]);
  });

  it("marks the check that failed, says why, and starts it again", async () => {
    const retry = vi.fn(async () => Promise.reject(new Error("The folder is gone")));
    const { container } = render(
      <Starting {...start} projectSettings failed error="Claude Code would bill an API key." retry={retry} />,
    );
    expect(checks()[2]).toBe("bad Claude Code didn't start");
    expect(screen.getByText("Claude Code would bill an API key.")).toBeTruthy();
    // The working Spark gives way to the still picture of a session coming round again.
    expect(container.querySelector(".kd-spark")).toBeNull();
    expect(container.querySelector(".kd-empty-picture")?.getAttribute("data-scene")).toBe("back");
    expect(container.querySelector(".kd-starting-time")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(retry).toHaveBeenCalledOnce();
    expect((await screen.findByRole("alert")).textContent).toBe("The folder is gone");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Start again" }).hasAttribute("disabled")).toBe(false),
    );
  });

  it("keeps counting when the first hello names the start, and counts again for a new one", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Starting {...start} sessionKey="" />);
    vi.advanceTimersByTime(3000);
    rerender(<Starting {...start} sessionKey="t1" />);
    expect(screen.getByText("3s")).toBeTruthy();
    rerender(<Starting {...start} sessionKey="t2" />);
    expect(screen.getByText("0s")).toBeTruthy();
    vi.useRealTimers();
  });

  it("counts seconds, then minutes", () => {
    expect(elapsed(4_200)).toBe("4s");
    expect(elapsed(64_000)).toBe("1m 4s");
  });

  it("uses the provider's name instead of Claude Code for Antigravity sessions", () => {
    const { rerender } = render(<Starting {...start} provider="antigravity" projectSettings={false} />);
    expect(checks()[2]).toBe("now Starting Antigravity");
    rerender(<Starting {...start} provider="antigravity" projectSettings ready />);
    expect(checks()[2]).toBe("done Antigravity is ready");
    rerender(<Starting {...start} provider="antigravity" projectSettings failed error="agy exited" />);
    expect(checks()[2]).toBe("bad Antigravity didn't start");
    cleanup();
    render(<StartingLine sessionKey="t1" provider="antigravity" />);
    expect(screen.getByRole("status").textContent).toBe("Starting Antigravity. Your message goes when it is ready.");
  });
});
