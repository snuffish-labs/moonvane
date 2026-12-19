// @vitest-environment jsdom
import { detectPlatform } from "@tanstack/react-hotkeys";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";
import "../setup-ui-sdk";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 10)));

/** A fake socket: `push` delivers a server message, `sent` holds what the page posted. */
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

const hello = (messages: unknown[] = []) => ({
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "t1",
  messages,
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
});
const agui = (chunk: Record<string, unknown>) => ({ type: "agui", chunk: { timestamp: 1, ...chunk } });

/** The text of each message the chat column was handed, by role. */
const transcript = () =>
  chatProps().messages.map((m) => [m.role, m.parts.map((p) => (p.type === "text" ? p.content : p.type)).join("")]);

// Klådler's chat column draws these messages; its own tests cover how they look.
describe("chat over useChat and AG-UI", () => {
  it("hands the chat column the transcript from hello, including notices", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(
      hello([
        { id: "u1", role: "user", parts: [{ type: "text", content: "hi there" }] },
        { id: "a1", role: "assistant", parts: [{ type: "text", content: "hello back" }] },
        { id: "n1", role: "system", parts: [{ type: "text", content: "Stopped." }], metadata: { vcNotice: true } },
      ]),
    );
    await tick();
    expect(transcript()).toEqual([
      ["user", "hi there"],
      ["assistant", "hello back"],
      ["system", "Stopped."],
    ]);
  });

  it("⌘L asks the chat column to focus the message box", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello());
    await tick();
    expect(chatProps().focusSignal).toBe(0);
    const mod = detectPlatform() === "mac" ? { metaKey: true } : { ctrlKey: true };
    fireEvent.keyDown(document.body, { key: "l", code: "KeyL", ...mod });
    fireEvent.keyUp(document.body, { key: "l", code: "KeyL", ...mod });
    expect(chatProps().focusSignal).toBe(1);
  });

  it("a hidden view takes no keys: ⌘L goes to the shown session only", async () => {
    const s = fakeSocket();
    const session = testSession();
    const { rerender } = render(<App session={session} chat={testChat} starting={testStarting} visible={false} />);
    await tick();
    await s.push(hello());
    await tick();
    const mod = detectPlatform() === "mac" ? { metaKey: true } : { ctrlKey: true };
    const pressL = () => {
      fireEvent.keyDown(document.body, { key: "l", code: "KeyL", ...mod });
      fireEvent.keyUp(document.body, { key: "l", code: "KeyL", ...mod });
    };
    pressL();
    expect(chatProps().focusSignal).toBe(0);
    rerender(<App session={session} chat={testChat} starting={testStarting} visible />);
    await tick();
    pressL();
    expect(chatProps().focusSignal).toBe(1);
  });

  it("streams text token by token into the column's messages", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello());
    await tick();
    await s.push(agui({ type: "RUN_STARTED", runId: "r1", threadId: "t1" }));
    await s.push(agui({ type: "TEXT_MESSAGE_START", messageId: "m1", role: "assistant" }));
    await s.push(agui({ type: "TEXT_MESSAGE_CONTENT", messageId: "m1", delta: "Hel" }));
    await tick();
    expect(transcript()).toEqual([["assistant", "Hel"]]);
    await s.push(agui({ type: "TEXT_MESSAGE_CONTENT", messageId: "m1", delta: "lo" }));
    await s.push(agui({ type: "TEXT_MESSAGE_END", messageId: "m1" }));
    await s.push(agui({ type: "RUN_FINISHED", runId: "r1", threadId: "t1", finishReason: "stop" }));
    await tick();
    expect(transcript()).toEqual([["assistant", "Hello"]]);
  });

  it("a snapshot from the server replaces the optimistic user message: one, no duplicate", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello());
    await tick();
    act(() => chatProps().send("build it"));
    await tick();
    const send = s.sent.find((m) => m.type === "send");
    expect(send).toMatchObject({ type: "send", text: "build it" });
    expect(typeof send?.runId).toBe("string");
    await s.push(
      agui({
        type: "MESSAGES_SNAPSHOT",
        messages: [{ id: "server-u1", role: "user", parts: [{ type: "text", content: "build it" }] }],
      }),
    );
    await s.push(agui({ type: "RUN_STARTED", runId: send?.runId, threadId: "t1" }));
    await s.push(agui({ type: "RUN_FINISHED", runId: send?.runId, threadId: "t1", finishReason: "stop" }));
    await tick();
    expect(transcript()).toEqual([["user", "build it"]]);
  });
});
