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

it("draws a view at once whose code was read ahead", async () => {
  const Ahead = lazyView(async () => Runs);
  await Ahead.read();
  render(
    <Suspense fallback={<p>Reading</p>}>
      <Ahead count={5} />
    </Suspense>,
  );
  expect(screen.getByText("5 runs")).toBeTruthy();
});

it("keeps what is in a view that stands when its code is read again ahead", async () => {
  const Box = lazyView(async () => () => <input aria-label="Name" />);
  const view = () => (
    <Suspense fallback={null}>
      <Box />
    </Suspense>
  );
  const { rerender } = render(view());
  const box = await screen.findByRole("textbox");
  await Box.read();
  rerender(view());
  expect(screen.getByRole("textbox")).toBe(box);
});

it("says why a view that couldn't be read ahead can't be drawn only once it is, and asks for it anew", async () => {
  const again = vi.fn(async () => Runs).mockRejectedValueOnce(new Error("Failed to fetch"));
  const Later = lazyView(again);
  await expect(Later.read()).rejects.toThrow("Failed to fetch");
  render(
    <Suspense fallback={null}>
      <Later count={7} />
    </Suspense>,
  );
  expect(await screen.findByText("7 runs")).toBeTruthy();
});
