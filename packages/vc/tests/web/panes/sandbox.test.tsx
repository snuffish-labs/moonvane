// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenCard } from "../../../src/shared/protocol";
import { App } from "../../../src/web/App";
import "../setup-ui-sdk";
import { liveMessage, screenMessage, screenOrigin } from "../../../src/shared/frame-protocol";
import { BackToCliDialog } from "../../../src/web/chrome/BackToCliDialog";
import { HandoverPage } from "../../../src/web/chrome/HandoverPage";
import { AppHotkeysRoot } from "../../../src/web/chrome/Hotkeys";
import { ScreenPane } from "../../../src/web/panes/ScreenPane";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";

afterEach(cleanup);

const card: ScreenCard = { id: "s1", file: "header-styles.html", index: 2, total: 2, url: "/cap/c/s1" };

describe("web sandbox", () => {
  it("screen iframe has no sandbox attribute: the screen port's origin isolates it", () => {
    // The Claude desktop app's browser never loads a sandboxed iframe (2026-12-03).
    const remote: ScreenCard = { ...card, url: "http://127.0.0.1:5001/cap/c/s1" };
    const { container } = render(<ScreenPane screen={remote} disabled={false} onSend={() => {}} onEvent={() => {}} />, {
      wrapper: AppHotkeysRoot,
    });
    const frame = container.querySelector("iframe")!;
    expect(frame.hasAttribute("sandbox")).toBe(false);
    expect(frame.getAttribute("src")).toBe("http://127.0.0.1:5001/cap/c/s1");
  });

  it("parent messages go only to the screen's origin", () => {
    const remote: ScreenCard = { ...card, url: "http://127.0.0.1:5001/cap/c/s1" };
    expect(screenOrigin(remote.url)).toBe("http://127.0.0.1:5001");
    const { container } = render(<ScreenPane screen={remote} disabled={false} onSend={() => {}} onEvent={() => {}} />, {
      wrapper: AppHotkeysRoot,
    });
    const win = container.querySelector("iframe")!.contentWindow!;
    const spy = vi.spyOn(win, "postMessage").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(spy).toHaveBeenCalledWith({ vc: "parent", type: "comment-mode", on: true }, "http://127.0.0.1:5001");
  });

  it("screenMessage: only the screen frame's window at the screen origin, only screen types", () => {
    const frame = {} as Window;
    const other = {} as Window;
    const SCREEN = "http://127.0.0.1:5001";
    const ev = (source: unknown, data: unknown, origin = SCREEN) => ({ source, data, origin }) as MessageEvent;
    const state = { vc: "screen", type: "state", state: {}, summary: "" };
    expect(screenMessage(ev(frame, state), frame, SCREEN)).not.toBeNull();
    expect(screenMessage(ev(other, state), frame, SCREEN)).toBeNull();
    // The screen navigated the frame elsewhere: same window, another origin.
    expect(screenMessage(ev(frame, state, "https://evil.example"), frame, SCREEN)).toBeNull();
    expect(
      screenMessage(ev(frame, { vc: "screen", type: "collected", state: {}, summary: "" }, "null"), frame, SCREEN),
    ).toBeNull();
    expect(
      screenMessage(ev(frame, { type: "answer", id: "a1", answer: { decision: "allow" } }), frame, SCREEN),
    ).toBeNull();
    expect(screenMessage(ev(frame, { vc: "screen", type: "answer", id: "a1" }), frame, SCREEN)).toBeNull();
    expect(screenMessage(ev(frame, { vc: "screen", type: "state" }), null, SCREEN)).toBeNull();
  });

  it("an approve message posted by a screen never reaches the server", async () => {
    const sent: unknown[] = [];
    const ws = vi.fn(function (this: Record<string, unknown>) {
      this.readyState = 1;
      this.send = (d: string) => sent.push(JSON.parse(d));
      this.close = () => {};
      setTimeout(() => {
        (this.onopen as () => void)?.();
        (this.onmessage as (e: { data: string }) => void)?.({
          data: JSON.stringify({
            type: "hello",
            context: { cwd: "/r", forkOf: null, sessionId: null },
            auth: "subscription",
            threadId: "t1",
            messages: [],
            cards: [{ id: "a1", kind: "approval", tool: "Bash", detail: "rm -rf /", rule: null }],
            openScreens: [card],
            busy: true,
            handover: null,
            stopped: false,
          }),
        });
      });
    });
    stubSocket(ws);
    const { container } = render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await act(() => new Promise((r) => setTimeout(r, 10)));
    const frame = container.querySelector("iframe")!;
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: frame.contentWindow,
          origin: location.origin,
          data: { type: "answer", id: "a1", answer: { decision: "allow" } },
        }),
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          source: frame.contentWindow,
          origin: location.origin,
          data: { vc: "screen", type: "answer", id: "a1" },
        }),
      );
    });
    expect(sent).toEqual([]);
    expect(chatProps().cards.map((c) => c.id)).toEqual(["a1"]);
    vi.unstubAllGlobals();
  });

  it("keys passed up by a focused frame reach only the view hotkeys, never Send", async () => {
    const sent: unknown[] = [];
    const ws = vi.fn(function (this: Record<string, unknown>) {
      this.readyState = 1;
      this.send = (d: string) => sent.push(JSON.parse(d));
      this.close = () => {};
      setTimeout(() => {
        (this.onopen as () => void)?.();
        (this.onmessage as (e: { data: string }) => void)?.({
          data: JSON.stringify({
            type: "hello",
            context: { cwd: "/r", forkOf: null, sessionId: null },
            auth: "subscription",
            threadId: "t1",
            messages: [],
            cards: [],
            openScreens: [card],
            busy: false,
            handover: null,
            stopped: false,
          }),
        });
      });
    });
    stubSocket(ws);
    try {
      const { container } = render(<App session={testSession()} chat={testChat} starting={testStarting} />);
      await act(() => new Promise((r) => setTimeout(r, 10)));
      const frame = container.querySelector("iframe")!;
      const body = container.querySelector(".body")!;
      const key = (data: Record<string, unknown>) =>
        act(() =>
          window.dispatchEvent(
            new MessageEvent("message", {
              source: frame.contentWindow,
              origin: location.origin,
              data: { vc: "screen", type: "key", shift: false, alt: false, ...data },
            }),
          ),
        );

      // A waiting screen leaves the chat drawer beside it; Z closes it (the body is maximized) and opens it again.
      expect(body.classList.contains("max")).toBe(false);
      key({ key: "z", code: "KeyZ" });
      expect(body.classList.contains("max")).toBe(true);
      key({ key: "z", code: "KeyZ" });
      expect(body.classList.contains("max")).toBe(false);
      key({ key: "z", code: "KeyZ" });
      expect(body.classList.contains("max")).toBe(true);
      key({ key: "Escape", code: "Escape" });
      expect(body.classList.contains("max")).toBe(false);

      // ?, : and f go on to the page's window, where Klådler's shortcuts sheet, command line and hints listen.
      const page: string[] = [];
      const onPage = (e: KeyboardEvent) => page.push(e.key);
      window.addEventListener("keydown", onPage);
      key({ key: "?", code: "Slash", shift: true });
      key({ key: ":", code: "Period", shift: true });
      key({ key: "f", code: "KeyF" });
      key({ key: "x", code: "KeyX" });
      // Swerty types : and ? with Option; f with Option is another key and stays in the view.
      key({ key: ":", code: "Period", shift: true, alt: true });
      key({ key: "?", code: "Minus", shift: true, alt: true });
      key({ key: "f", code: "KeyF", alt: true });
      window.removeEventListener("keydown", onPage);
      expect(page).toEqual(["?", ":", "f", ":", "?"]);

      // Send is Mod+Shift+Enter; the frame cannot claim a modifier it has no field for.
      key({ key: "Enter", code: "Enter", shift: true, meta: true, ctrl: true });
      await act(() => new Promise((r) => setTimeout(r, 10)));
      expect(sent.filter((m) => (m as { type?: string }).type !== "hello")).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("web components per Build contract", () => {
  it("Back to CLI confirm lists what gets denied and cancelled", () => {
    render(
      <BackToCliDialog
        cards={[{ id: "a", kind: "approval", tool: "Bash", detail: "x", rule: null }]}
        screenFile="header-styles.html"
        onStay={() => {}}
        onGo={() => {}}
      />,
    );
    expect(screen.getByText("Stop here and continue in the terminal?")).toBeTruthy();
    expect(screen.getByText(/1 approval waiting/).textContent).toBe("1 approval waiting → denied");
    expect(screen.getByText(/waiting → /, { selector: "li:nth-child(2)" }).textContent).toBe(
      "Screen header-styles.html waiting → cancelled (your picks so far are saved)",
    );
    // Names stay the words; each button shows its key.
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.replace(b.querySelector(".kbd")?.textContent ?? "", ""))).toEqual([
      "Stay",
      "Stop and hand over",
    ]);
    expect(screen.getByRole("button", { name: "Stay" }).querySelector(".kbd")?.textContent).toBe("Esc");
    expect(screen.getByRole("button", { name: "Stop and hand over" }).querySelector(".kbd")).not.toBeNull();
  });

  it("every button with a shortcut shows its key", () => {
    const remote: ScreenCard = { ...card, url: "http://127.0.0.1:5001/cap/c/s1" };
    render(
      <ScreenPane
        screen={remote}
        disabled={false}
        onSend={() => {}}
        onEvent={() => {}}
        onMaximize={() => {}}
        nav={{ index: 2, total: 2, onBack: () => {} }}
      />,
      { wrapper: AppHotkeysRoot },
    );
    const key = (name: string) =>
      (screen.queryByRole("button", { name }) ?? screen.getByRole("radio", { name })).querySelector(".kbd")
        ?.textContent;
    expect(key("Comment")).toBe("C");
    expect(key("Draw")).toBe("D");
    expect(key("Send to Claude")).toMatch(/↵|Enter/);
    fireEvent.click(screen.getByRole("button", { name: "Draw" }));
    expect(key("▭ Box")).toBe("B");
    expect(key("〰 Pen")).toBe("W");
    expect(key("↗ Arrow")).toBe("A");
  });

  it("hand-over page has the command, Copy, result path, the warning and no composer", () => {
    const { container } = render(
      <HandoverPage
        handover={{
          command: "cd /r && claude --resume 7f2c91ab",
          cwd: "/r",
          sessionId: "7f2c91ab",
          resultPath: "/a/result.json",
          originalId: "3439c035-x",
          toOriginal: false,
          copyId: null,
          handback: null,
          returnTo: "cli",
          appUrl: "claude://resume?session=7f2c91ab",
          openedApp: false,
        }}
      />,
    );
    expect(screen.getByText("Continue in your terminal")).toBeTruthy();
    expect(screen.getByText("cd /r && claude --resume 7f2c91ab")).toBeTruthy();
    expect(screen.getByText("Copy")).toBeTruthy();
    expect(screen.getByText(/older than this one/).textContent).toBe(
      "Your original terminal session (3439c035) is older than this one: don't continue there.",
    );
    expect(container.querySelector("textarea")).toBeNull();
  });
});

describe("liveMessage: the live frame's messages are checked against the protocol", () => {
  const frame = {} as Window;
  const LIVE = "http://127.0.0.1:7000";
  const ev = (data: unknown, source: unknown = frame, origin = LIVE) => ({ source, data, origin }) as MessageEvent;
  const el = { selector: "body > h1", text: "Hi", html: "<h1>Hi</h1>", styles: { color: "rgb(0, 0, 0)" } };

  it("takes only the live frame's window at the live origin, with known types", () => {
    expect(
      liveMessage(ev({ vc: "live", type: "ready", load: "a", url: `${LIVE}/`, title: "T" }), frame, LIVE),
    ).toMatchObject({ type: "ready" });
    expect(
      liveMessage(ev({ vc: "live", type: "ready", load: "a", url: "/", title: "T" }, {} as Window), frame, LIVE),
    ).toBeNull();
    // The app navigated the frame elsewhere: same window, another origin.
    expect(
      liveMessage(
        ev({ vc: "live", type: "ready", load: "a", url: "/", title: "T" }, frame, "https://evil.example"),
        frame,
        LIVE,
      ),
    ).toBeNull();
    expect(liveMessage(ev({ vc: "screen", type: "state", state: {}, summary: "" }), frame, LIVE)).toBeNull();
    expect(
      liveMessage(ev({ vc: "live", type: "answer", id: "c1", answer: { decision: "allow" } }), frame, LIVE),
    ).toBeNull();
    expect(liveMessage(ev({ vc: "live", type: "submit" }), frame, LIVE)).toBeNull();
    expect(liveMessage(ev({ vc: "live", type: "mode", mode: "pick" }), frame, LIVE)).toEqual({
      vc: "live",
      type: "mode",
      mode: "pick",
    });
    expect(liveMessage(ev({ vc: "live", type: "mode", mode: "send" }), frame, LIVE)).toBeNull();
    expect(liveMessage(ev({ vc: "live", type: "key", key: "x".repeat(33), code: "KeyX" }), frame, LIVE)).toBeNull();
  });

  it("drops a malformed annotation and keeps the valid ones, and trims what it keeps", () => {
    const ok = { kind: "pick", id: "p1", url: `${LIVE}/`, note: "", element: el };
    expect(liveMessage(ev({ vc: "live", type: "annotations", load: "a", items: [ok] }), frame, LIVE)).toMatchObject({
      items: [ok],
    });
    const bad = [
      { ...ok, kind: "approve" },
      { ...ok, id: "" },
      { ...ok, note: 5 },
      { ...ok, element: { ...el, html: "x".repeat(5000) } },
      { ...ok, element: { ...el, selector: undefined } },
      {
        kind: "draw",
        id: "d1",
        url: "/",
        note: "",
        drawing: { x: 0, y: 0, w: "1", h: 1, width: 800, note: "", elements: [] },
        elements: [],
      },
    ];
    for (const b of bad)
      expect(
        liveMessage(ev({ vc: "live", type: "annotations", load: "a", items: [ok, b] }), frame, LIVE),
        JSON.stringify(b).slice(0, 60),
      ).toEqual({ vc: "live", type: "annotations", load: "a", items: [ok] });
    // A note over the cap loses only that note, not the rest of the load.
    const long = { ...ok, id: "p2", note: "x".repeat(2001) };
    expect(liveMessage(ev({ vc: "live", type: "annotations", load: "a", items: [long, ok] }), frame, LIVE)).toEqual({
      vc: "live",
      type: "annotations",
      load: "a",
      items: [ok],
    });
    expect(
      liveMessage(ev({ vc: "live", type: "annotations", load: "a", items: Array(51).fill(ok) }), frame, LIVE),
    ).toBeNull();
    const extra = liveMessage(
      ev({
        vc: "live",
        type: "annotations",
        load: "a",
        items: [
          {
            ...ok,
            element: {
              ...el,
              styles: { color: "red", evil: { x: 1 } },
              source: { file: "src/A.tsx", line: 3, via: "data-source", extra: 1 },
            },
            sneaky: true,
          },
        ],
      }),
      frame,
      LIVE,
    );
    expect(extra).toMatchObject({
      items: [{ element: { styles: { color: "red" }, source: { file: "src/A.tsx", line: 3, via: "data-source" } } }],
    });
    expect((extra as { items: Record<string, unknown>[] }).items[0]!.sneaky).toBeUndefined();
  });
});
