// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../src/renderer/ErrorBoundary.js";
import { lazyView } from "../../src/renderer/lazy-view.js";

const Runs = ({ count }: { count: number }) => <p>{count} runs</p>;
const load = vi.fn(async () => Runs).mockRejectedValueOnce(new Error("Failed to fetch History.js"));
const History = lazyView(load);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("asks for a view's code once more on Show it again when it couldn't be read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("moonvane", { viewFailed: async () => "a1b2c3" });
  render(
    <ErrorBoundary view="History">
      <Suspense fallback={null}>
        <History count={3} />
      </Suspense>
    </ErrorBoundary>,
  );
  expect((await screen.findByRole("alert")).textContent).toContain("History couldn't be shown");
  expect(load).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Show it again" }));
  expect(await screen.findByText("3 runs")).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});
