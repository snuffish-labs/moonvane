// @vitest-environment jsdom

import "../../helpers/setup-ui-sdk.js";
import {
  ANTIGRAVITY_CAPABILITIES,
  CLAUDE_CAPABILITIES,
  type ProviderCapabilities,
  type ProviderId,
} from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionView } from "../../../src/renderer/session/SessionView.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import type { ChatSlotProps, SessionSettings } from "../../../src/renderer/session/types.js";
import { menuLabel, resetTo, SessionMenu } from "../../../src/renderer/session-menu/SessionMenu.js";

afterEach(cleanup);

function fakeSocket(): { socket: SessionSocket; emit: (msg: unknown) => void } {
  const socket: SessionSocket = {
    readyState: 0,
    send: vi.fn(),
    close: vi.fn(),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const emit = (msg: unknown) => socket.onmessage?.({ data: JSON.stringify(msg) });
  return { socket, emit };
}

function openWithHello(provider?: ProviderId, capabilities?: ProviderCapabilities) {
  const { socket, emit } = fakeSocket();
  const client = new SessionClient(() => socket, undefined, provider);
  client.open();
  (socket as { readyState: number }).readyState = 1;
  socket.onopen?.();
  emit({
    type: "hello",
    threadId: "t1",
    auth: "subscription",
    busy: false,
    ...(provider && { provider }),
    ...(capabilities && { capabilities }),
  });
  return { client, emit };
}

const SETTINGS: SessionSettings = {
  model: "sonnet",
  effort: "high",
  mode: "default",
  models: [
    { value: "default", displayName: "Default", description: "Default", resolvedModel: "sonnet", efforts: ["high"] },
    { value: "sonnet", displayName: "Sonnet", description: "Fast", resolvedModel: "sonnet", efforts: ["low", "high"] },
  ],
  readOnly: false,
};

describe("SessionClient capability parsing", () => {
  it("defaults to CLAUDE_CAPABILITIES when hello omits provider and capabilities", () => {
    const { client } = openWithHello();
    expect(client.getSnapshot().state.provider).toBe("claude");
    expect(client.getSnapshot().state.capabilities).toEqual(CLAUDE_CAPABILITIES);
  });

  it("initializes Antigravity capabilities from constructor provider and updates from hello", () => {
    const { socket } = fakeSocket();
    const client = new SessionClient(() => socket, undefined, "antigravity");
    expect(client.getSnapshot().state.provider).toBe("antigravity");
    expect(client.getSnapshot().state.capabilities).toEqual(ANTIGRAVITY_CAPABILITIES);
  });

  it("parses custom capability flags from hello", () => {
    const custom: ProviderCapabilities = { ...ANTIGRAVITY_CAPABILITIES, steer: true, effort: true };
    const { client } = openWithHello("antigravity", custom);
    expect(client.getSnapshot().state.capabilities).toEqual(custom);
  });
});

describe("SessionView capability gating", () => {
  it("exposes aside, rewind, remove, steer, and per-task stop under CLAUDE_CAPABILITIES", () => {
    const { client } = openWithHello("claude", CLAUDE_CAPABILITIES);
    let captured: ChatSlotProps | null = null;
    render(
      <SessionView
        sessionId="s1"
        client={client}
        visible
        onReview={vi.fn()}
        starting={() => null}
        chat={(props) => {
          captured = props;
          return <div />;
        }}
      />,
    );
    expect(captured).not.toBeNull();
    const slot = captured as unknown as ChatSlotProps;
    expect(slot.aside).toBeDefined();
    expect(slot.commands.some((c) => c.name === "btw")).toBe(true);
    expect(slot.rewind).toBeTypeOf("function");
    expect(slot.remove).toBeTypeOf("function");
    expect(slot.sendQueuedNow).toBeTypeOf("function");
    expect(slot.subagents.stop).toBeTypeOf("function");
  });

  it("hides aside, /btw, rewind, removeTurn, steer, and per-task stop under ANTIGRAVITY_CAPABILITIES", () => {
    const { client, emit } = openWithHello("antigravity", ANTIGRAVITY_CAPABILITIES);
    let captured: ChatSlotProps | null = null;
    render(
      <SessionView
        sessionId="s2"
        client={client}
        visible
        onReview={vi.fn()}
        starting={() => null}
        chat={(props) => {
          captured = props;
          return <div />;
        }}
      />,
    );
    act(() => {
      emit({ type: "busy", busy: false });
    });
    expect(captured).not.toBeNull();
    const slot = captured as unknown as ChatSlotProps;
    expect(slot.aside).toBeUndefined();
    expect(slot.commands.some((c) => c.name === "btw")).toBe(false);
    expect(slot.rewind).toBeUndefined();
    expect(slot.rewindFiles).toBeUndefined();
    expect(slot.remove).toBeUndefined();
    expect(slot.putBack).toBeUndefined();
    expect(slot.sendQueuedNow).toBeNull();
    expect(slot.subagents.stop).toBeUndefined();
  });
});

describe("SessionMenu capability gating", () => {
  const menuProps = {
    mac: true,
    settings: SETTINGS,
    current: "sonnet",
    context: { percent: 25 },
    live: true,
    change: vi.fn(),
    askDefault: vi.fn(async () => "Sonnet"),
    onReset: vi.fn(),
    onCompact: vi.fn(),
    onRename: vi.fn(),
    done: false,
    onMarkDone: vi.fn(),
    onArchive: vi.fn(),
    onBackToCli: vi.fn(),
    onHandOff: vi.fn(),
    starting: false,
    onRunPlan: vi.fn(),
    folders: <div data-testid="extra-folders">Extra folders</div>,
  };

  it("shows Effort, Extra folders, Compact context, and Back to CLI under CLAUDE_CAPABILITIES", () => {
    render(<SessionMenu {...menuProps} capabilities={CLAUDE_CAPABILITIES} />);
    const trigger = screen.getByRole("button");
    expect(trigger.textContent).toContain("high");
    fireEvent.click(trigger);
    expect(screen.getByRole("radiogroup", { name: "Effort" })).toBeTruthy();
    expect(screen.getByTestId("extra-folders")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Compact context/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Back to CLI/ })).toBeTruthy();
  });

  it("hides Effort, Extra folders, Compact context, and Back to CLI under ANTIGRAVITY_CAPABILITIES", () => {
    render(<SessionMenu {...menuProps} capabilities={ANTIGRAVITY_CAPABILITIES} />);
    const trigger = screen.getByRole("button");
    expect(trigger.textContent).not.toContain("high");
    fireEvent.click(trigger);
    expect(screen.queryByRole("radiogroup", { name: "Effort" })).toBeNull();
    expect(screen.queryByTestId("extra-folders")).toBeNull();
    expect(screen.queryByRole("button", { name: /Compact context/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to CLI/ })).toBeNull();
  });

  it("omits effort from menuLabel and resetTo when effort capability is false", () => {
    expect(menuLabel(SETTINGS, "sonnet", { percent: 25 }, ANTIGRAVITY_CAPABILITIES)).toBe("Sonnet · ctx 25%");
    expect(resetTo("default", false, ANTIGRAVITY_CAPABILITIES).msgs).toEqual([
      { type: "set-model", model: null },
      { type: "set-mode", mode: "default", own: true },
    ]);
  });
});
