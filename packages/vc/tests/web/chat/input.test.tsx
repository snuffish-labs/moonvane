// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../setup-ui-sdk";
import { App } from "../../../src/web/App";
import { ChatItem } from "../../../src/web/chat/ChatItem";
import { appendQuote, quoteBlock } from "../../../src/web/chat/Quote";
import { lastUserImages } from "../../../src/web/state/chat-connection";
import { chatProps, stubSocket, testChat, testSession, testStarting } from "../session";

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
  context: { cwd: "/r", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "t1",
  messages: [],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
};

describe("Markdown replies", () => {
  it("renders Markdown and keeps raw HTML escaped", () => {
    const message = {
      id: "a",
      role: "assistant",
      parts: [{ type: "text", content: "**bold** and `code`\n\n- one\n- two\n\n<img src=x onerror=alert(1)>" }],
    };
    const { container } = render(<ChatItem message={message as never} />);
    expect(container.querySelector(".msg-ai strong")?.textContent).toBe("bold");
    expect(container.querySelector(".msg-ai code")?.textContent).toBe("code");
    expect(container.querySelectorAll(".msg-ai li")).toHaveLength(2);
    expect(container.querySelector(".msg-ai img")).toBeNull();
  });
});

describe("quotes", () => {
  it("quotes each line and starts on its own paragraph", () => {
    expect(quoteBlock("a\nb")).toBe("> a\n> b\n\n");
    expect(quoteBlock("x", "a.html")).toBe("> From a.html:\n> x\n\n");
    expect(appendQuote("", "> q\n\n")).toBe("> q\n\n");
    expect(appendQuote("hi\n", "> q\n\n")).toBe("hi\n\n> q\n\n");
  });
});

const png = () => new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" });

describe("attached images", () => {
  it("an attached image waits in the column and goes out with the message", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push(hello);
    await tick();
    act(() => chatProps().attach([png()]));
    await tick(50);
    expect(chatProps().attachments).toHaveLength(1);
    act(() => chatProps().send("what is this"));
    await tick();
    const sent = s.sent.find((m) => m.type === "send");
    expect(sent?.text).toBe("what is this");
    expect(sent?.images).toEqual([{ mimeType: "image/png", data: "iVBORw==" }]);
    expect(chatProps().attachments).toEqual([]);
  });

  it("Send while a screen waits sends the attached image with the screen and clears it", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push({ ...hello, openScreens: [{ id: "s1", file: "a.html", url: "/cap/c/s1", index: 1, total: 1 }] });
    await tick();
    act(() => chatProps().attach([png()]));
    await tick(50);
    act(() => chatProps().setDraft("like this"));
    act(() => chatProps().send("like this"));
    // No frame answers the collect in jsdom, so the pane falls back after its 1.5 s wait.
    await vi.waitFor(() => expect(s.sent.find((m) => m.type === "screen-submit")).toBeTruthy(), { timeout: 3000 });
    expect(s.sent.find((m) => m.type === "screen-submit")).toMatchObject({
      id: "s1",
      result: { message: "like this" },
      images: [{ mimeType: "image/png", data: "iVBORw==" }],
    });
    await tick();
    expect(chatProps().attachments).toEqual([]);
  });

  it("a second Send while the screen's picks are on their way sends nothing more", async () => {
    const s = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await s.push({ ...hello, openScreens: [{ id: "s1", file: "a.html", url: "/cap/c/s1", index: 1, total: 1 }] });
    await tick();
    act(() => chatProps().setDraft("like this"));
    act(() => chatProps().send("like this"));
    act(() => chatProps().send("like this"));
    await vi.waitFor(() => expect(s.sent.find((m) => m.type === "screen-submit")).toBeTruthy(), { timeout: 3000 });
    await tick(50);
    expect(s.sent.filter((m) => m.type === "screen-submit")).toHaveLength(1);
  });

  it("lastUserImages reads the data images of the last user message", () => {
    const msgs = [
      {
        id: "u",
        role: "user",
        parts: [
          { type: "image", source: { type: "data", value: "AA==", mimeType: "image/gif" } },
          { type: "text", content: "x" },
        ],
      },
    ];
    expect(lastUserImages(msgs)).toEqual([{ mimeType: "image/gif", data: "AA==" }]);
  });
});
