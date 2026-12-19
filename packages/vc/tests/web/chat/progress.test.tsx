// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import { toolStatus } from "../../../src/web/chat/Progress";
import { initialState, reduce } from "../../../src/web/state/state";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";
import "../setup-ui-sdk";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));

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
const call = { type: "tool-call", id: "c1", name: "Bash", arguments: "{}", state: "input-complete" } as const;

describe("tool status", () => {
  it("a tool call is running until its result arrives, and idle once the turn ended without one", () => {
    expect(toolStatus(call, new Map([["c1", "error"]]), true)).toBe("error");
    expect(toolStatus(call, new Map(), true)).toBe("running");
    expect(toolStatus(call, new Map(), false)).toBe("idle");
  });
});

describe("working and Stop", () => {
  it("tells the chat column Claude is working; its Stop sends interrupt", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ busy: true }));
    await tick();
    expect(chatProps().working).toBe(true);
    act(() => chatProps().stop());
    expect(s.sent.filter((m) => m.type === "interrupt")).toHaveLength(1);
    await s.push({ type: "busy", busy: false });
    await tick();
    expect(chatProps().working).toBe(false);
  });
});

describe("sent screen", () => {
  const card = { id: "s1", file: "a.html", url: "/cap/c/s1", index: 1, total: 1 };

  it("stays as sentScreen after Send, and clears when the next screen comes or it was cancelled", () => {
    let s = reduce(initialState, { type: "screen", screen: card } as never);
    s = reduce(s, { type: "screen-closed", id: "s1", status: "sent" });
    expect(s.screen).toBeNull();
    expect(s.sentScreen?.id).toBe("s1");
    expect(reduce(s, { type: "screen", screen: { ...card, id: "s2" } } as never).sentScreen).toBeNull();
    const cancelled = reduce(reduce(initialState, { type: "screen", screen: card } as never), {
      type: "screen-closed",
      id: "s1",
      status: "cancelled",
    });
    expect(cancelled.sentScreen).toBeNull();
  });

  it("sends the footer's note as the screen's message, before the draft", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ openScreens: [card] }));
    await tick();
    fireEvent.change(screen.getByLabelText("Message for the whole screen"), { target: { value: "  bigger gaps  " } });
    act(() => chatProps().setDraft("and warmer colours"));
    fireEvent.click(screen.getByRole("button", { name: "Send to Claude" }));
    // No frame answers the collect in jsdom, so the pane falls back after its 1.5 s wait.
    await vi.waitFor(() => expect(s.sent.find((m) => m.type === "screen-submit")).toBeTruthy(), { timeout: 3000 });
    expect(s.sent.find((m) => m.type === "screen-submit")).toMatchObject({
      id: "s1",
      result: { message: "bigger gaps\n\nand warmer colours" },
    });
  });

  it("keeps the same frame in view, dimmed, with no Send button", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello({ openScreens: [card] }));
    await tick();
    const frame = screen.getByTitle("a.html");
    await s.push({ type: "screen-closed", id: "s1", status: "sent" });
    await s.push({ type: "busy", busy: true });
    await tick();
    expect(screen.getByTitle("a.html")).toBe(frame);
    expect(frame.closest(".pane")?.className).toBe("pane sent");
    expect(screen.queryByRole("button", { name: "Send to Claude" })).toBeNull();
    expect(screen.getByText("Sent · Claude is working…")).toBeTruthy();
  });
});
