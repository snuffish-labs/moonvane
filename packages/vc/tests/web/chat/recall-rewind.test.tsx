// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASH_FLAG, type ScreenCard } from "../../../src/shared/protocol";
import { App } from "../../../src/web/App";
import { ChatItem } from "../../../src/web/chat/ChatItem";
import { initialState, reduce } from "../../../src/web/state/state";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";
import "../setup-ui-sdk";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tick = (ms = 10) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

function fakeSocket() {
  const sent: Record<string, unknown>[] = [];
  let push: (m: unknown) => void = () => {};
  const ws = vi.fn(function (this: Record<string, unknown>) {
    this.readyState = 1;
    this.send = (d: string) => sent.push(JSON.parse(d));
    this.close = () => {};
    push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
    setTimeout(() => (this.onopen as () => void)?.());
  });
  stubSocket(ws);
  return { sent, push: (m: unknown) => act(() => push(m)) };
}

const card = (n: number): ScreenCard => ({
  id: `s${n}`,
  file: `screen-${n}.html`,
  index: n,
  total: n,
  url: `http://127.0.0.1:1/cap/c/s${n}`,
});

const hello = (extra: Record<string, unknown> = {}) => ({
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: "11111111-2222-3333-4444-555555555555" },
  auth: "subscription",
  threadId: "t1",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "first idea" }] },
    { id: "a1", role: "assistant", parts: [{ type: "text", content: "ok" }] },
    { id: "u2", role: "user", parts: [{ type: "text", content: "second idea" }] },
  ],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  ...extra,
});

describe("rewind and ! in the app", () => {
  it("Rewind sends the message id and puts its text back in the draft", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello());
    await tick();
    const rewind = chatProps().rewind;
    if (!rewind) throw new Error("no rewind");
    act(() => rewind(chatProps().messages[0] as never));
    expect(s.sent.at(-1)).toEqual({ type: "rewind", messageId: "u1" });
    expect(chatProps().draft).toBe("first idea");
  });

  it("no Rewind while Claude works; the chat's messages are the history for Arrow Up", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ busy: true }));
    await tick();
    expect(chatProps().rewind).toBeUndefined();
    expect(chatProps().history).toEqual(["first idea", "second idea"]);
  });

  it("! runs a shell command instead of messaging Claude", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello());
    await tick();
    act(() => chatProps().setDraft("! git status"));
    act(() => chatProps().send("! git status"));
    expect(s.sent.at(-1)).toEqual({ type: "bash", command: "git status" });
    expect(chatProps().draft).toBe("");
  });

  it("renders a shell result with its failure", () => {
    const m = {
      id: "b",
      role: "system",
      parts: [{ type: "text", content: "boom" }],
      metadata: { [BASH_FLAG]: { command: "x", output: "boom", exitCode: 2, timedOut: false } },
    };
    const { container } = render(<ChatItem message={m as never} />);
    expect(container.querySelector(".msg-bash pre")?.textContent).toBe("boom");
    expect(container.querySelector(".bash-status")?.textContent).toBe("exit code 2");
  });
});

/** The step count in the pane in view: topics, `02 / 03`. */
const at = () => document.querySelector(".pane:not([hidden]) .steps-count")?.textContent;
const stepBack = () => fireEvent.keyDown(document.body, { key: "ArrowLeft", code: "ArrowLeft", altKey: true });

describe("stepping back through screens", () => {
  it("the reducer keeps every screen shown", () => {
    let s = reduce(initialState, { ...hello({ screens: [card(1)] }), type: "hello" } as never);
    s = reduce(s, { type: "screen", screen: card(2) });
    s = reduce(s, { type: "screen", screen: card(2) });
    expect(s.screens.map((x) => x.id)).toEqual(["s1", "s2"]);
  });

  it("previews earlier screens read-only and keeps the current one mounted", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ screens: [card(1), card(2), card(3)], openScreens: [card(3)], busy: true }));
    await tick();
    expect(at()).toBe("03 / 03");
    stepBack();
    expect(at()).toBe("02 / 03");
    expect(screen.getByTitle("screen-2.html")).toBeTruthy();
    // The waiting screen stays loaded, out of view.
    expect(screen.getByTitle("screen-3.html").closest(".pane")!.hasAttribute("hidden")).toBe(true);
    stepBack();
    expect(at()).toBe("01 / 03");
    // The first topic has none before it.
    stepBack();
    expect(at()).toBe("01 / 03");
    fireEvent.click(screen.getByRole("button", { name: "Back to the current screen" }));
    expect(screen.queryByTitle("screen-1.html")).toBeNull();
    expect(screen.getByTitle("screen-3.html").closest(".pane")!.hasAttribute("hidden")).toBe(false);
  });

  it("Alt+Left and Alt+Right step through the screens, like Alt+[ and Alt+]", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ screens: [card(1), card(2), card(3)], openScreens: [card(3)], busy: true }));
    await tick();
    const alt = (key: string, code: string) => fireEvent.keyDown(document.body, { key, code, altKey: true });
    alt("ArrowLeft", "ArrowLeft");
    expect(at()).toBe("02 / 03");
    alt("[", "BracketLeft");
    expect(at()).toBe("01 / 03");
    alt("ArrowRight", "ArrowRight");
    expect(at()).toBe("02 / 03");
  });

  it("with no screen open, steps back to the last one and closes again", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ screens: [card(1), card(2)] }));
    await tick();
    fireEvent.click(screen.getByRole("button", { name: /Step back to the last screen/ }));
    expect(at()).toBe("02 / 02");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("Screens Claude shows appear here.")).toBeTruthy();
  });
});
