// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { whenHidden } from "../../../src/renderer/help/helping.js";

beforeEach(() =>
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  ),
);
afterEach(() => vi.unstubAllGlobals());

it("gives up a mark that a start covers, which keeps its size", async () => {
  document.body.innerHTML = '<div><button type="button">?</button></div>';
  const [view, mark] = [document.querySelector("div"), document.querySelector("button")];
  if (!view || !mark) throw new Error("no mark");
  const gone = vi.fn();
  const stop = whenHidden(mark, gone);
  view.setAttribute("inert", "");
  await vi.waitFor(() => expect(gone).toHaveBeenCalledOnce());
  stop();
  view.removeAttribute("inert");
  view.setAttribute("inert", "");
  await Promise.resolve();
  expect(gone).toHaveBeenCalledOnce();
});
