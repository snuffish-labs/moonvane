// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreenCard } from "../../../src/shared/protocol";
import { App } from "../../../src/web/App";
import { stubSocket, testChat, testSession, testStarting } from "../session";
import "../setup-ui-sdk";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
const tick = (ms = 10) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const card: ScreenCard = { id: "s1", file: "layout.html", index: 1, total: 1, url: "http://127.0.0.1:5001/cap/c/s1/" };

async function mount(opts: { stopped?: boolean } = {}) {
  const sock = fakeSocket();
  const view = render(<App session={testSession()} chat={testChat} starting={testStarting} />);
  await tick();
  await sock.push({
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
    stopped: opts.stopped ?? false,
    live: null,
  });
  return { ...view, sock };
}

const stage = () => document.querySelector(".pane-panel") as HTMLElement;

describe("the stage beside the chat", () => {
  it("stays out of view while the session has no screen, so the chat has the whole width", async () => {
    await mount();
    expect(stage().hidden).toBe(true);
    expect(document.querySelector(".body")!.classList.contains("no-stage")).toBe(true);
    expect(screen.queryByText("Screens Claude shows appear here.")).toBeNull();
  });

  it("comes back with the first screen", async () => {
    const { sock } = await mount();
    await sock.push({ type: "screen", screen: card });
    expect(stage().hidden).toBe(false);
    expect(document.querySelector(".body")!.classList.contains("no-stage")).toBe(false);
  });

  it("comes back for Live, from the strip's button or L, and goes again when Live closes", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Open your app live/ }));
    expect(stage().hidden).toBe(false);
    expect(screen.getByLabelText("App URL on this machine")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(stage().hidden).toBe(true);
    fireEvent.keyDown(document.body, { key: "l", code: "KeyL" });
    expect(stage().hidden).toBe(false);
  });

  it("stays for a stopped session, whose Resume lives there", async () => {
    await mount({ stopped: true });
    expect(stage().hidden).toBe(false);
    expect(screen.getByText("This session has stopped.")).toBeTruthy();
  });
});
