// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OtherAppPane } from "../../../src/renderer/app-pane/OtherAppPane.js";
import type { OtherAppShown } from "../../../src/shared/other-app.js";

const shown: OtherAppShown = {
  app: { id: "com.apple.calculator", name: "Calculator" },
  picture: "data:image/png;base64,iVBO",
  act: "clicks %",
  at: { x: 0.5, y: 0.25, width: 0.2, height: 0.1 },
  using: true,
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(now: Partial<OtherAppShown>, close = vi.fn(async () => undefined)) {
  const stop = vi.fn(async () => undefined);
  vi.stubGlobal("moonvane", { otherApp: { close, stop } });
  const head = document.body.appendChild(document.createElement("div"));
  render(<OtherAppPane session="s1" shown={{ ...shown, ...now }} head={head} />);
  return { stop, close };
}
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

it("shows the app's window with what Claude does, and stops its turn", async () => {
  const { stop } = mount({});
  expect(screen.getByRole("img", { name: "The window of Calculator" })).toBeTruthy();
  expect(screen.getByText("clicks %").textContent).toBe("Claude clicks %");
  await click(/^Stop/);
  expect(stop.mock.calls).toEqual([["s1"]]);
});

it("is closed once Claude's turn is over, and says why when it can't be", async () => {
  const close = vi.fn(async () => {
    throw new Error("Claude still uses the app. Stop it first.");
  });
  mount({ act: null, at: null, using: false }, close);
  expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
  expect(screen.getByText("no longer uses Calculator")).toBeTruthy();
  await click("Close");
  expect(close.mock.calls).toEqual([["s1"]]);
  expect(screen.getByRole("alert").textContent).toContain("Stop it first");
});
