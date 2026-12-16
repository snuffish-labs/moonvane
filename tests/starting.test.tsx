// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { elapsed, Starting } from "../src/renderer/window/Starting.js";

afterEach(cleanup);

describe("a session's starting state", () => {
  it("names the session and its folder, with the Spark at work", () => {
    const { container } = render(
      <Starting
        name="shop-web"
        failed={false}
        context="/Users/snuffish/work/shop-web · new session"
        error={null}
        sessionKey="t1"
        retry={vi.fn(async () => undefined)}
      />,
    );
    expect(screen.getByRole("heading", { name: "shop-web" })).toBeTruthy();
    expect(screen.getByText("~/work/shop-web · new session")).toBeTruthy();
    expect(screen.getByText("Starting Claude Code and checking your subscription…")).toBeTruthy();
    expect(container.querySelector(".kd-spark")?.getAttribute("data-spinner")).toBe("twinkle");
    expect(container.textContent).not.toMatch(/Visual Companion|vc|CLI/);
  });

  it("says why it didn't start, with the Spark still, and starts it again", async () => {
    const retry = vi.fn(async () => Promise.reject(new Error("The folder is gone")));
    const { container } = render(
      <Starting
        name="shop-web"
        failed
        context="/home/snuffish/shop-web · new session"
        error="Claude Code would bill an API key."
        sessionKey="t1"
        retry={retry}
      />,
    );
    expect(screen.getByText("Claude Code didn't start")).toBeTruthy();
    expect(screen.getByText("Claude Code would bill an API key.")).toBeTruthy();
    expect(container.querySelector(".kd-spark")?.getAttribute("data-spinner")).toBe("none");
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
    const props = { name: "shop-web", failed: false, context: "/w · new session", error: null, retry: vi.fn() };
    const { rerender } = render(<Starting {...props} sessionKey="" />);
    vi.advanceTimersByTime(3000);
    rerender(<Starting {...props} sessionKey="t1" />);
    expect(screen.getByText("3s")).toBeTruthy();
    rerender(<Starting {...props} sessionKey="t2" />);
    expect(screen.getByText("0s")).toBeTruthy();
    vi.useRealTimers();
  });

  it("counts seconds, then minutes", () => {
    expect(elapsed(4_200)).toBe("4s");
    expect(elapsed(64_000)).toBe("1m 4s");
  });
});
