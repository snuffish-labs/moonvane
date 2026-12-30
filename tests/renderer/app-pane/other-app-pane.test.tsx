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

it("shows what the window holds in words, where there is no picture of it", () => {
  const button = (name: string) => ({ role: "button", name, enabled: true });
  const read = {
    ...{ title: "Sign in", cut: false },
    parts: [
      { role: "label", name: "Welcome", enabled: true },
      { role: "text box", name: "Name", value: "Åsa", enabled: true },
      { role: "text box", name: "Password", untold: true as const, enabled: true },
      ...["OK", "Cancel"].map(button),
      { role: "spin button", name: "Age", value: "7", enabled: true },
      { role: "text", name: "Town", value: "", enabled: true },
      { role: "check box", name: "Remember me", value: "off", enabled: true },
    ],
  };
  Element.prototype.scrollIntoView = vi.fn();
  mount({ picture: null, at: null, read, on: 3, act: "clicks OK" });
  const words = screen.getByLabelText("What Claude reads");
  const rows = [...words.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
  expect(rows).toEqual([
    ["Window", "Sign in"],
    ["Text", "Welcome"],
    ["Fields", "NameÅsaPassword holds something that isn't read: it can be a password"],
    ["Buttons", "OKCancel"],
    ["Number", "Age, 7"],
    ["Field", "Townempty"],
    ["Switch", "Remember me, off"],
  ]);
  expect(words.querySelector("[aria-current]")?.textContent).toBe("OK");
});

it("offers a live picture where there are words, and says why when it isn't sure of the window", async () => {
  const share = vi.fn(async () => {
    throw new Error("You picked “Notes”, which isn't Calculator's.");
  });
  const read = { title: "Calculator", parts: [], cut: false };
  const words = { ...shown, picture: null, at: null, read, live: null };
  const { rerender } = render(<OtherAppPane session="s1" shown={words} head={null} />);
  vi.stubGlobal("moonvane", { otherApp: { share } });
  await click("Share its picture");
  expect(share.mock.calls).toEqual([["s1"]]);
  expect(screen.getByRole("alert").textContent).toContain("isn't Calculator's");
  expect(screen.getByLabelText("What Claude reads")).toBeTruthy();
  rerender(<OtherAppPane session="s1" shown={{ ...words, live: "data:image/png;base64,iVBO" }} head={null} />);
  expect(screen.getByText(/You share the window/).textContent).toBe("You share the window Calculator");
  expect(screen.getByAltText("The window of Calculator")).toBeTruthy();
  expect(screen.queryByLabelText("What Claude reads")).toBeNull();
  expect(screen.getByRole("button", { name: "Pick another window" })).toBeTruthy();
});
