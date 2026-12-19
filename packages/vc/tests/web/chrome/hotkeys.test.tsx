// @vitest-environment jsdom
import { detectPlatform } from "@tanstack/react-hotkeys";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, isEmbeddedInKladler } from "../../../src/web/App";
import { AppHotkeysRoot, ShortcutsDialog, sessionShortcuts, useKeyLabel } from "../../../src/web/chrome/Hotkeys";
import { PHONE_QUERY } from "../../../src/web/state/useMediaQuery";
import "../setup-ui-sdk";
import { stubMatchMedia } from "../match-media";
import { stubSocket, testChat, testSession, testStarting } from "../session";

const mac = detectPlatform() === "mac";
/** Mod is Cmd on macOS and Ctrl elsewhere. */
const mod = mac ? { metaKey: true } : { ctrlKey: true };

const press = (key: string, code: string, init: KeyboardEventInit = {}) => {
  fireEvent.keyDown(document.body, { key, code, ...init });
  fireEvent.keyUp(document.body, { key, code, ...init });
};
const pressQuestion = () => press("?", "Slash", { shiftKey: true });

/** The rebinding sheet, as the top bar's ⌨ and the ⋯ menu open it; Klådler's own sheet owns ?. */
function Sheet() {
  const [open, setOpen] = useState(true);
  return <AppHotkeysRoot>{open && <ShortcutsDialog onClose={() => setOpen(false)} />}</AppHotkeysRoot>;
}

describe("keyboard shortcuts", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("the cheat sheet lists every app shortcut, Escape closes it", () => {
    render(<Sheet />);
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    for (const name of ["Focus the message box", "Scroll the chat to the top", "Narrow the chat", "Back to CLI"]) {
      expect(dialog.textContent).toContain(name);
    }
    // The pane's own keys are listed too, fixed (not rebindable).
    const pane = within(dialog).getByRole("heading", { name: "Pane" }).closest("section")!;
    expect(
      Array.from(pane.querySelectorAll("tr")).map((tr) => tr.querySelector(".shortcut-name")!.textContent),
    ).toEqual([
      "Show or hide the Live pane",
      "Open the inbox list (two or more screens waiting)",
      "Accept the recommendation and send (when the screen offers it)",
      "Grow the screen strip into the sheet, or back",
      "Go to a screen by name or number",
    ]);
    expect(pane.querySelectorAll("button")).toHaveLength(0);
    press("Escape", "Escape");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  });

  it("? opens nothing in the session view: it is Klådler's shortcuts sheet", () => {
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    pressQuestion();
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  });

  it("Mod+/ opens ShortcutsDialog in a live session (and ignores hidden views), while ? stays Klådler's", async () => {
    let push: (m: unknown) => void = () => {};
    stubSocket(
      vi.fn(function (this: Record<string, unknown>) {
        this.readyState = 1;
        this.send = () => {};
        this.close = () => {};
        push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
      }),
    );
    const session = testSession();
    const { rerender } = render(
      <App session={session} chat={testChat} starting={testStarting} embedded visible={false} />,
    );
    await act(async () =>
      push({
        type: "hello",
        context: { cwd: "/r", forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "t1",
        messages: [],
        cards: [],
        openScreens: [],
        screens: [],
        busy: false,
        handover: null,
        stopped: false,
      }),
    );
    // Hidden session ignores Mod+/.
    press("/", "Slash", mod);
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();

    // Visible live session opens ShortcutsDialog on Mod+/ and closes on Escape; ? still opens nothing here.
    rerender(<App session={session} chat={testChat} starting={testStarting} embedded visible />);
    pressQuestion();
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
    press("/", "Slash", mod);
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
    press("Escape", "Escape");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  });

  it("embedded Klådler mode suppresses PhoneBar below 768px and duplicate useAttention alerts", async () => {
    expect(isEmbeddedInKladler({ protocol: "app:" })).toBe(true);
    expect(isEmbeddedInKladler({ protocol: "http:" })).toBe(false);

    stubMatchMedia([PHONE_QUERY]);
    let push: (m: unknown) => void = () => {};
    stubSocket(
      vi.fn(function (this: Record<string, unknown>) {
        this.readyState = 1;
        this.send = () => {};
        this.close = () => {};
        push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
      }),
    );
    document.title = "Klådler";
    const hiddenProp = Object.getOwnPropertyDescriptor(document, "hidden");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    try {
      const session = testSession();
      const { container, rerender } = render(
        <App session={session} chat={testChat} starting={testStarting} embedded />,
      );
      await act(async () =>
        push({
          type: "hello",
          context: { cwd: "/r", forkOf: null, sessionId: null },
          auth: "subscription",
          threadId: "t1",
          messages: [],
          cards: [],
          openScreens: [],
          screens: [],
          busy: true,
          handover: null,
          stopped: false,
        }),
      );
      expect(container.querySelector(".phone-bar")).toBeNull();
      // Finishing a turn while hidden must NOT mutate document.title in embedded Klådler mode.
      await act(async () => push({ type: "busy", busy: false }));
      expect(document.title).toBe("Klådler");

      // Standalone (embedded=false) preserves PhoneBar below 768px and attention title alerts.
      rerender(<App session={session} chat={testChat} starting={testStarting} embedded={false} />);
      expect(container.querySelector(".phone-bar")).not.toBeNull();
      await act(async () => push({ type: "busy", busy: true }));
      await act(async () => push({ type: "busy", busy: false }));
      expect(document.title).toBe("(1) Klådler");
    } finally {
      if (hiddenProp) Object.defineProperty(document, "hidden", hiddenProp);
      else delete (document as { hidden?: boolean }).hidden;
      document.title = "";
    }
  });

  it("lists the session's keys for Klådler's sheet, as the user bound them", () => {
    localStorage.setItem("vc.hotkeys", JSON.stringify({ "app.back": "Mod+Shift+L", "chat.stop": null }));
    const rows = sessionShortcuts();
    const back = rows.find((r) => r.name === "Back to CLI");
    expect(back).toEqual({ group: "App", name: "Back to CLI", keys: mac ? "⇧⌘L" : "Ctrl⇧L" });
    expect(rows.find((r) => r.name === "Scroll the chat to the top")?.keys).toBe("G G");
    // Unassigned keys are left out; the pane's fixed keys come last.
    expect(rows.some((r) => r.name === "Stop Claude")).toBe(false);
    expect(rows.at(-1)).toEqual({ group: "Pane", name: "Go to a screen by name or number", keys: "G S" });
  });

  it("Z maximizes the screen by hiding the chat, Z or Escape restores", async () => {
    // A started session with a screen: while Claude Code starts, the connecting overlay holds the view keys.
    const screen = { id: "s1", file: "a.html", index: 1, total: 1, url: "/cap/c/s1" };
    let push: (m: unknown) => void = () => {};
    const ws = vi.fn(function (this: Record<string, unknown>) {
      this.readyState = 1;
      this.send = () => {};
      this.close = () => {};
      push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
    });
    stubSocket(ws);
    const { container } = render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    const body = container.querySelector(".body")!;
    press("z", "KeyZ");
    expect(body.classList.contains("max")).toBe(false);
    await act(async () =>
      push({
        type: "hello",
        context: { cwd: "/r", forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "t1",
        messages: [],
        cards: [],
        openScreens: [screen],
        screens: [screen],
        busy: false,
        handover: null,
        stopped: false,
      }),
    );
    // f is Klådler's hints now (decision 0016), not maximize.
    press("f", "KeyF");
    expect(body.classList.contains("max")).toBe(false);
    press("z", "KeyZ");
    expect(body.classList.contains("max")).toBe(true);
    press("z", "KeyZ");
    expect(body.classList.contains("max")).toBe(false);

    press("z", "KeyZ");
    press("Escape", "Escape");
    expect(body.classList.contains("max")).toBe(false);
  });

  it("Esc Esc leaves a text field; one Esc keeps it focused", () => {
    const { container } = render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    const field = document.createElement("textarea");
    container.append(field);
    field.focus();
    const esc = () => {
      fireEvent.keyDown(field, { key: "Escape", code: "Escape" });
      fireEvent.keyUp(field, { key: "Escape", code: "Escape" });
    };
    esc();
    expect(document.activeElement).toBe(field);
    esc();
    expect(document.activeElement).not.toBe(field);
  });

  it("Escape while recording cancels the recording and the sheet stays open", () => {
    render(<Sheet />);
    const change = screen.getByRole("button", { name: "Change shortcut for Back to CLI" });
    fireEvent.click(change);
    expect(change.textContent).toBe("Press keys…");
    press("Escape", "Escape");
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
    expect(change.textContent).not.toBe("Press keys…");
    // Nothing is recording now: the next Escape closes the sheet.
    press("Escape", "Escape");
    expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  });

  it("records a new binding, rejects one in use and saves the rebinding", () => {
    render(<Sheet />);
    const change = screen.getByRole("button", { name: "Change shortcut for Back to CLI" });

    // Mod+L belongs to "Focus the message box": rejected, still recording.
    fireEvent.click(change);
    expect(change.textContent).toBe("Press keys…");
    press("l", "KeyL", mod);
    press("Enter", "Enter");
    expect(
      screen
        .getAllByRole("status")
        .map((s) => s.textContent)
        .join("\n"),
    ).toContain("Focus the message box");
    expect(localStorage.getItem("vc.hotkeys")).toBeNull();

    // Backspace drops the rejected step; Mod+Shift+L is free.
    press("Backspace", "Backspace");
    press("L", "KeyL", { ...mod, shiftKey: true });
    press("Enter", "Enter");
    expect(JSON.parse(localStorage.getItem("vc.hotkeys")!)).toEqual({ "app.back": "Mod+Shift+L" });
    expect(screen.getByRole("button", { name: "Reset" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(JSON.parse(localStorage.getItem("vc.hotkeys")!)).toEqual({});
  });

  it("key chips pack the keys with symbols: Ctrl⇧E, Alt←, ⇧R, G G", () => {
    render(<KeyLabels />);
    const expected = mac ? "⇧⌘E|⌥←|⇧R|G G" : "Ctrl⇧E|Alt←|⇧R|G G";
    expect(screen.getByTestId("labels").textContent).toBe(expected);
  });
});

function KeyLabels() {
  const label = useKeyLabel();
  return (
    <span data-testid="labels">
      {[label("Mod+Shift+E"), label("Alt+ArrowLeft"), label("Shift+R"), label(["G", "G"])].join("|")}
    </span>
  );
}
