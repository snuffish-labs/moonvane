// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import "../setup-ui-sdk";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tick = (ms = 10) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

function fakeSocket() {
  let push: (m: unknown) => void = () => {};
  const ws = vi.fn(function (this: Record<string, unknown>) {
    this.readyState = 1;
    this.send = () => {};
    this.close = () => {};
    push = (m) => (this.onmessage as (e: { data: string }) => void)({ data: JSON.stringify(m) });
    setTimeout(() => (this.onopen as () => void)?.());
  });
  stubSocket(ws);
  return { push: (m: unknown) => act(() => push(m)) };
}

const hello = (over: Record<string, unknown> = {}) => ({
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "t1",
  messages: [],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  ...over,
});

const reply = (id: string, text: string) => ({
  type: "agui",
  chunk: {
    type: "MESSAGES_SNAPSHOT",
    timestamp: 1,
    messages: [{ id, role: "assistant", parts: [{ type: "text", content: text }] }],
  },
});

const body = () => document.querySelector(".body")!;
// Z hides the chat and shows it again; the View menu's Maximize does the same.
const toggleChat = () => fireEvent.keyDown(document.body, { key: "z", code: "KeyZ" });
const card = { id: "s1", file: "header-styles.html", index: 1, total: 1, url: "/cap/c/s1" };

describe("the chat drawer", () => {
  it("has no top bar and no rail strip on the desktop: the chat sits straight beside the stage", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    expect(document.querySelector(".bar")).toBeNull();
    expect(document.querySelector(".rail-strip")).toBeNull();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    // The drawer has no header of its own: Klådler's title bar names the session and its folder.
    expect(document.querySelector(".drawer-header")).toBeNull();
  });

  it("stays open beside a screen that arrives; Z closes it and opens it again", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    await sock.push({ type: "screen", screen: card });
    await tick();
    expect(body().classList.contains("max")).toBe(false);
    toggleChat();
    expect(body().classList.contains("max")).toBe(true);
    toggleChat();
    expect(body().classList.contains("max")).toBe(false);
  });

  it("opens when a turn ends with no screen waiting, and stays closed when one waits", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    // An earlier screen keeps the stage up with none waiting.
    await sock.push(hello({ screens: [card] }));
    toggleChat();
    expect(body().classList.contains("max")).toBe(true);
    await sock.push({ type: "busy", busy: true });
    await sock.push({ type: "busy", busy: false });
    expect(body().classList.contains("max")).toBe(false);

    await sock.push({ type: "screen", screen: card });
    await tick();
    toggleChat();
    await sock.push({ type: "busy", busy: true });
    await sock.push({ type: "busy", busy: false });
    expect(body().classList.contains("max")).toBe(true);
  });

  it("while closed, the latest line shows Claude's last reply and opens the chat", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello({ screens: [card] }));
    toggleChat();
    await sock.push(reply("a1", "Built the header."));
    await tick();
    expect(document.querySelector(".latest-line")?.textContent).toContain("Built the header.");
    fireEvent.click(screen.getByRole("button", { name: "Open chat ›" }));
    expect(body().classList.contains("max")).toBe(false);
    expect(document.querySelector(".latest-line")).toBeNull();
  });

  it("hands the chat column vc's starter chips for an empty chat", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    expect(chatProps().starters).toContainEqual(["Map this folder", "/vc:explain "]);
  });

  it("stays open with no screen to show: Z has no stage to give the window to", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    toggleChat();
    expect(body().classList.contains("max")).toBe(false);
  });
});
