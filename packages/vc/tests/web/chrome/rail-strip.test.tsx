// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import "../setup-ui-sdk";
import { chatProps, stubSocket, testChat, testSession } from "../session";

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
  chunk: { type: "MESSAGES_SNAPSHOT", timestamp: 1, messages: [{ id, role: "assistant", parts: [{ type: "text", content: text }] }] },
});

const body = () => document.querySelector(".body")!;
const chatButton = () => document.querySelector<HTMLButtonElement>(".strip-chat")!;
const card = { id: "s1", file: "header-styles.html", index: 1, total: 1, url: "/cap/c/s1" };

describe("the rail strip and the chat drawer", () => {
  it("has no top bar on the desktop; the strip holds Chat with its key, the status, ⋯ and Back", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    expect(document.querySelector(".bar")).toBeNull();
    expect(chatButton().getAttribute("aria-expanded")).toBe("true");
    expect(chatButton().lastElementChild?.classList.contains("kbd")).toBe(true);
    expect(document.querySelector(".strip-status")?.getAttribute("title")).toContain("Subscription");
    expect(document.querySelector(".strip-more")).not.toBeNull();
    expect(document.querySelector(".strip-back")?.getAttribute("title")).toBe("Back to CLI");
    // The drawer has no header of its own: Klådler's title bar names the session and its folder.
    expect(document.querySelector(".drawer-header")).toBeNull();
  });

  it("stays open beside a screen that arrives; a click on Chat closes it and opens it again", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    await sock.push({ type: "screen", screen: card });
    await tick();
    expect(body().classList.contains("max")).toBe(false);
    fireEvent.click(chatButton());
    expect(body().classList.contains("max")).toBe(true);
    fireEvent.click(chatButton());
    expect(body().classList.contains("max")).toBe(false);
    expect(chatButton().getAttribute("aria-expanded")).toBe("true");
  });

  it("opens when a turn ends with no screen waiting, and stays closed when one waits", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    fireEvent.click(chatButton());
    expect(body().classList.contains("max")).toBe(true);
    await sock.push({ type: "busy", busy: true });
    await sock.push({ type: "busy", busy: false });
    expect(body().classList.contains("max")).toBe(false);

    await sock.push({ type: "screen", screen: card });
    await tick();
    fireEvent.click(chatButton());
    await sock.push({ type: "busy", busy: true });
    await sock.push({ type: "busy", busy: false });
    expect(body().classList.contains("max")).toBe(true);
  });

  it("counts the replies that came while it was closed, and shows the last one in the latest line", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    fireEvent.click(chatButton());
    expect(document.querySelector(".strip-unread")).toBeNull();
    await sock.push(reply("a1", "Built the header."));
    await tick();
    expect(document.querySelector(".strip-unread")?.textContent).toBe("● 1");
    expect(document.querySelector(".latest-line")?.textContent).toContain("Built the header.");
    fireEvent.click(screen.getByRole("button", { name: "Open chat ›" }));
    expect(body().classList.contains("max")).toBe(false);
    expect(document.querySelector(".strip-unread")).toBeNull();
    expect(document.querySelector(".latest-line")).toBeNull();
  });

  it("the ⋯ menu holds Alerts, Export, History and the shortcuts, with no key: ? is Klådler's own sheet", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    fireEvent.click(document.querySelector(".strip-more")!);
    await tick();
    const menu = screen.getByRole("dialog", { name: "Session menu" });
    expect(menu.textContent).toContain("Alerts");
    expect(menu.textContent).toContain("⇩ Export");
    expect(menu.textContent).toContain("☰ History");
    const shortcuts = screen.getByRole("button", { name: /Keyboard shortcuts/ });
    expect(shortcuts.querySelector(".kbd")).toBeNull();
  });

  it("hands the chat column vc's starter chips for an empty chat", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} />);
    await tick();
    await sock.push(hello());
    expect(chatProps().starters).toContainEqual(["Map this folder", "/vc:explain "]);
  });
});
