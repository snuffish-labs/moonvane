// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/web/App";
import { connectingState, initialState, reduce } from "../../../src/web/state/state";
import "../setup-ui-sdk";
import { stubSocket, testChat, testSession, testStarting } from "../session";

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
  auth: "starting",
  threadId: "t1",
  messages: [],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  ...over,
});

const overlay = () => screen.queryByRole("dialog", { name: /Claude Code/ });
const body = () => document.querySelector(".body")!;

describe("connecting overlay", () => {
  it("covers the chat and pane with Klådler's starting state while Claude Code starts, and lifts on subscription", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    expect(screen.getByRole("dialog", { name: "Starting Claude Code" }).textContent).toBe(
      "Starting · /r · new session · connected",
    );
    // The page under it, the chat column too, takes no clicks, focus or keys.
    expect(body().hasAttribute("inert")).toBe(true);
    expect(document.querySelector(".rail")?.closest("[inert]")).toBe(body());

    await sock.push({ type: "project-settings", loaded: true });
    expect(overlay()?.textContent).toBe("Starting · /r · new session · connected · project settings");

    // Ready: every check stays on screen a moment, done, before the view lifts.
    await sock.push({ type: "auth", auth: "subscription" });
    expect(overlay()?.textContent).toBe("Ready · /r · new session · connected · project settings");
    await tick(800);
    expect(overlay()).toBeNull();
    expect(body().hasAttribute("inert")).toBe(false);
  });

  it("hands a failed start's reason to the starting state", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(hello());
    await sock.push({ type: "auth", auth: "failed", error: "Claude Code would bill an API key." });
    expect(screen.getByRole("dialog", { name: "Claude Code didn't start" }).textContent).toBe(
      "Didn't start · /r · new session · connected · Claude Code would bill an API key.",
    );
  });

  it("a trust question in the chat lifts it, or the start could never finish", async () => {
    const sock = fakeSocket();
    render(<App session={testSession()} chat={testChat} starting={testStarting} />);
    await tick();
    await sock.push(
      hello({
        cards: [
          { id: "c1", kind: "trust", cwd: "/r", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } },
        ],
      }),
    );
    expect(overlay()).toBeNull();
    expect(body().hasAttribute("inert")).toBe(false);
    await sock.push({ type: "card-closed", id: "c1" });
    expect(overlay()).not.toBeNull();
  });

  it("only a start gets it: not a failure after a good start, a stopped or a handed-over session", () => {
    let s = reduce(initialState, hello() as never);
    expect(connectingState(s)).toBe("starting");
    s = reduce(s, { type: "auth", auth: "subscription" });
    s = reduce(s, { type: "auth", auth: "failed", error: "token rejected" });
    expect(connectingState(s)).toBeNull();
    expect(s.authError).toBe("token rejected");
    // A new session starts over.
    s = reduce(s, hello({ threadId: "t2" }) as never);
    expect(connectingState(s)).toBe("starting");
    expect(connectingState({ ...s, stopped: true })).toBeNull();
    expect(connectingState({ ...s, handover: { sessionId: "x" } as never })).toBeNull();
  });
});
