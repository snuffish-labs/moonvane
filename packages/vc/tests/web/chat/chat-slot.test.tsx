// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import type { ChatSlotProps } from "../../../src/web/chat-slot";
import { stubSocket, testSession, testStarting } from "../session";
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

const hello = {
  type: "hello",
  context: { cwd: "/r", forkOf: null, sessionId: "11111111-2222-3333-4444-555555555555" },
  auth: "subscription",
  threadId: "t1",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "first idea" }] },
    { id: "a1", role: "assistant", parts: [{ type: "text", content: "ok" }] },
  ],
  cards: [{ id: "t", kind: "trust", cwd: "/r", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } }],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
};

describe("the chat slot", () => {
  it("renders the given chat column in place of vc's chat, and sends what it sends", async () => {
    const s = fakeSocket();
    let last: ChatSlotProps | undefined;
    render(
      <App
        session={testSession()}
        starting={testStarting}
        chat={(props) => {
          last = props;
          return <p>Klådler's column with {props.messages.length} messages</p>;
        }}
      />,
    );
    await tick();
    await s.push(hello);
    await tick();
    expect(screen.getByText("Klådler's column with 2 messages")).toBeTruthy();
    expect(screen.queryByLabelText("Message Claude")).toBeNull();
    expect(document.querySelector(".rail .chat")).toBeNull();
    expect(last?.live).toBe(true);
    await act(() => last?.send("next idea"));
    expect(s.sent.at(-1)).toMatchObject({ type: "send", text: "next idea" });
    const user = last?.messages[0];
    if (!user) throw new Error("no user message");
    act(() => last?.rewind?.(user));
    expect(s.sent.at(-1)).toEqual({ type: "rewind", messageId: "u1" });
    expect(last?.draft).toBe("first idea");
    // The cards come as data for Klådler to render, and its answers go to the session.
    expect(last?.cards).toEqual([
      { id: "t", kind: "trust", cwd: "/r", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } },
    ]);
    expect(screen.queryByText("Load this folder's settings?")).toBeNull();
    act(() => last?.answer("t", { trusted: true }));
    expect(s.sent.at(-1)).toEqual({ type: "answer", id: "t", answer: { trusted: true } });
  });
});
