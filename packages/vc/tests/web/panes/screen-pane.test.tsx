// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ScreenCard } from "../../../src/shared/protocol";
import { AppHotkeysRoot } from "../../../src/web/chrome/Hotkeys";
import { ScreenPane } from "../../../src/web/panes/ScreenPane";
import "../setup-ui-sdk";

afterEach(cleanup);

const card: ScreenCard = {
  id: "s5",
  file: "chrome-desktop.html",
  index: 5,
  total: 5,
  url: "http://127.0.0.1:1/cap/c/s5/",
};

const pane = (extra: Partial<Parameters<typeof ScreenPane>[0]> = {}) =>
  render(
    <AppHotkeysRoot>
      <ScreenPane screen={card} disabled={false} onSend={() => {}} onEvent={() => {}} {...extra} />
    </AppHotkeysRoot>,
  );

describe("the topic count in the pane toolbar", () => {
  it("counts topics, zero-padded, at the left of the toolbar, with no step buttons beside it", () => {
    const { container } = pane({ nav: { index: 3, total: 7 } });
    expect(container.querySelector(".pane-toolbar > .steps .steps-count")?.textContent).toBe("03 / 07");
    expect(screen.queryByRole("button", { name: "Previous topic" })).toBeNull();
  });

  it("falls back to the screen's own index while previewing (no nav)", () => {
    const { container } = pane({ preview: { onExit: () => {}, exitLabel: "Back to the current screen" } });
    expect(container.querySelector(".pane-toolbar")?.textContent).toContain("screen 5 of 5");
  });
});

describe("the desktop pane: toolbar, stage and inspector", () => {
  const local: ScreenCard = { ...card, url: "/cap/c/s5/" };
  const fromFrame = (container: HTMLElement, data: Record<string, unknown>) => {
    const frame = container.querySelector("iframe")!;
    act(
      () =>
        void window.dispatchEvent(
          new MessageEvent("message", {
            source: frame.contentWindow,
            origin: location.origin,
            data: { vc: "screen", ...data },
          }),
        ),
    );
  };

  it("holds the send controls in the docked inspector; Send waits while offline, with the picks kept", () => {
    const { container, rerender } = pane({ screen: local, nav: { index: 5, total: 5 } });
    expect(container.querySelector(".stage-wrap > .inspector .send")?.textContent).toContain("Send to Claude");
    expect(container.querySelector(".inspector .insp-title")?.textContent).toBe("This screen");
    expect(container.querySelector(".inspector")?.textContent).not.toContain("Send waits");
    rerender(
      <AppHotkeysRoot>
        <ScreenPane
          screen={local}
          disabled={false}
          offline
          onSend={() => {}}
          onEvent={() => {}}
          nav={{ index: 5, total: 5 }}
        />
      </AppHotkeysRoot>,
    );
    expect(container.querySelector(".inspector")?.textContent).toContain(
      "Send waits for the connection; your picks are kept.",
    );
    expect((container.querySelector(".inspector .send") as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the screen's own heading as the title, the file name after it, and falls back to the file name", () => {
    const { container } = pane({ screen: local, nav: { index: 5, total: 5 } });
    expect(container.querySelector(".pane-title")?.textContent).toBe("chrome-desktop.html");
    fromFrame(container, { type: "title", title: "Transcript styles · round 7" });
    expect(container.querySelector(".pane-title")?.textContent).toBe("Transcript styles · round 7");
    expect(container.querySelector(".pane-file")?.textContent).toBe("chrome-desktop.html");
  });

  it("names the app theme's dark only once ☾ Dark is pressed", async () => {
    const { container } = pane({ screen: local, nav: { index: 5, total: 5 } });
    const chip = () => container.querySelector(".insp-chip")?.textContent;
    fromFrame(container, { type: "state", state: {}, summary: "Picked: B · dark" });
    expect(chip()).toBe("This screen · Picked: B · Send ›");
    fireEvent.click(screen.getByRole("button", { name: /^View/ }));
    fireEvent.click(await screen.findByRole("button", { name: "☾ Dark" }));
    fromFrame(container, { type: "state", state: {}, summary: "Picked: B · dark" });
    expect(chip()).toBe("This screen · Picked: B · dark · Send ›");
  });

  it("opens screens in the theme Settings saved, and takes a change from Settings while open", async () => {
    localStorage.setItem("vc.screenTheme", "dark");
    try {
      pane({ screen: local, nav: { index: 5, total: 5 } });
      fireEvent.click(screen.getByRole("button", { name: /^View/ }));
      const darkButton = () => screen.findByRole("button", { name: "☾ Dark" });
      expect((await darkButton()).getAttribute("aria-pressed")).toBe("true");
      localStorage.setItem("vc.screenTheme", "light");
      act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "vc.screenTheme" })));
      expect((await darkButton()).getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(await darkButton());
      localStorage.setItem("vc.optionsLayout", "columns");
      act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "vc.optionsLayout" })));
      // A change to the layout leaves this pane's ☾ Dark as pressed.
      expect((await darkButton()).getAttribute("aria-pressed")).toBe("true");
    } finally {
      localStorage.removeItem("vc.optionsLayout");
      localStorage.removeItem("vc.screenTheme");
    }
  });

  it("takes a note for Claude over several lines: Shift+Enter adds a line, Enter sends", () => {
    let sent = 0;
    pane({ screen: local, nav: { index: 5, total: 5 }, onSend: () => void sent++ });
    const note = screen.getByPlaceholderText("Note for Claude");
    expect(note.tagName).toBe("TEXTAREA");
    fireEvent.keyDown(note, { key: "Enter", shiftKey: true });
    expect(sent).toBe(0);
    fireEvent.keyDown(note, { key: "Enter" });
    expect(sent).toBe(1);
  });

  it("a pinch from the frame steps the zoom, which View names; nothing floats over the stage", async () => {
    const { container } = pane({ screen: local, nav: { index: 5, total: 5 } });
    expect(container.querySelector(".stage-wrap .pane-view")).toBeNull();
    fromFrame(container, { type: "zoom", dir: 1 });
    expect(container.querySelector(".frame-stage.zoomed")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View · 110%" }));
    expect(await screen.findByRole("button", { name: /Reset zoom, now 110%/ })).toBeTruthy();
  });
});
