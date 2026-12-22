// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AppError, ErrorBannerQueue, MAX_ERROR_BANNERS } from "../../../src/main/app/error-banner.js";
import { ErrorBanner } from "../../../src/renderer/window/ErrorBanner.js";
import type { ErrorsBridge } from "../../../src/shared/ipc.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function bridgeFor(queue: ErrorBannerQueue): { bridge: ErrorsBridge; push: (errors: AppError[]) => void } {
  const listeners = new Set<(errors: AppError[]) => void>();
  return {
    bridge: {
      onChange(fn) {
        listeners.add(fn);
        // Matches preload's initial errors:get hydration of buffered errors.
        fn(queue.list());
        return () => listeners.delete(fn);
      },
      async dismiss(id) {
        queue.dismiss(id);
      },
    },
    push(errors) {
      for (const fn of listeners) fn(errors);
    },
  };
}

describe("ErrorBannerQueue", () => {
  it("buffers errors before a listener attaches, deduplicates identical visible ones, and allows re-adding after dismiss", () => {
    const pushed: AppError[][] = [];
    const queue = new ErrorBannerQueue((list) => pushed.push(list));

    const first = queue.push("A session stopped", "Exited with code 1\n\nError id abc123.");
    const dup = queue.push("A session stopped", "Exited with code 1\n\nError id abc123.");
    expect(dup).toEqual(first);
    expect(pushed).toHaveLength(1);
    expect(queue.list()).toEqual([first]);

    expect(queue.dismiss("missing")).toBe(false);
    expect(pushed).toHaveLength(1);

    expect(queue.dismiss(first.id)).toBe(true);
    expect(queue.list()).toEqual([]);
    expect(pushed).toHaveLength(2);

    const again = queue.push("A session stopped", "Exited with code 1\n\nError id abc123.");
    expect(again.id).not.toBe(first.id);
    expect(queue.list()).toEqual([again]);
  });

  it(`caps active banners at ${MAX_ERROR_BANNERS} by dropping the oldest`, () => {
    const queue = new ErrorBannerQueue(() => {});
    for (let i = 1; i <= MAX_ERROR_BANNERS + 2; i++) {
      queue.push(`Error ${i}`, `Detail ${i}`);
    }
    const list = queue.list();
    expect(list).toHaveLength(MAX_ERROR_BANNERS);
    expect(list[0]?.title).toBe("Error 3");
    expect(list.at(-1)?.title).toBe(`Error ${MAX_ERROR_BANNERS + 2}`);
  });
});

describe("ErrorBanner", () => {
  it("renders buffered errors on mount as alerts, updates live on push, and dismisses one at a time", async () => {
    let notify: (errors: AppError[]) => void = () => {};
    const queue = new ErrorBannerQueue((list) => notify(list));
    const { bridge, push } = bridgeFor(queue);
    notify = push;

    // Buffered before the window mounts (e.g. corrupt settings.json at startup).
    queue.push("MoonVane could not read its settings", "Unexpected token\n\nError id 112233.");

    render(<ErrorBanner errors={bridge} />);
    expect(screen.getByRole("alert").textContent).toContain("MoonVane could not read its settings");
    expect(screen.getByRole("alert").textContent).toContain("Error id 112233.");

    // A second runtime error arrives live after mount.
    act(() => {
      queue.push("A session stopped", "Process exited unexpectedly");
    });
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);

    // Dismissing the first keeps the second visible.
    fireEvent.click(screen.getByRole("button", { name: "Dismiss MoonVane could not read its settings" }));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("A session stopped");

    // Dismissing the last removes the banner container altogether.
    fireEvent.click(screen.getByRole("button", { name: "Dismiss A session stopped" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders nothing when there are no active errors and logs if dismiss rejects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("ipc failed");
    const bridge: ErrorsBridge = {
      onChange(fn) {
        fn([]);
        return () => {};
      },
      dismiss: vi.fn(() => Promise.reject(boom)),
    };

    const { container, rerender } = render(<ErrorBanner errors={bridge} />);
    expect(container.firstChild).toBeNull();

    const withOne: ErrorsBridge = {
      onChange(fn) {
        fn([{ id: "1", title: "Disk full", detail: "ENOSPC" }]);
        return () => {};
      },
      dismiss: vi.fn(() => Promise.reject(boom)),
    };
    rerender(<ErrorBanner errors={withOne} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss Disk full" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(errorSpy).toHaveBeenCalledWith("Couldn't dismiss error banner:", boom);
  });
});
