// @vitest-environment jsdom

import type { SubagentInfo } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ChatSlotProps } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ChatColumn } from "../src/renderer/chat/ChatColumn.js";

afterEach(cleanup);

const agent: SubagentInfo = {
  id: "task1",
  toolUseId: null,
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: null,
  status: "running",
  background: false,
  startedAt: Date.now(),
  endedAt: null,
  tokens: null,
  toolUses: 0,
  summary: null,
  result: null,
  steps: [],
  droppedSteps: 0,
};

function column(props: Partial<ChatSlotProps> = {}) {
  const handlers = {
    setDraft: vi.fn(),
    send: vi.fn(),
    stop: vi.fn(),
    attach: vi.fn(),
    removeAttachment: vi.fn(),
    answer: vi.fn(),
    onReview: vi.fn(),
  };
  render(
    <ChatColumn
      header={<header>~/project</header>}
      messages={[{ id: "u1", role: "user", parts: [{ type: "text", content: "Map this folder" }] }]}
      busy={false}
      working={false}
      live={true}
      draft="next"
      rewind={undefined}
      commands={[]}
      history={[]}
      attachments={[]}
      focusSignal={0}
      starters={[]}
      cards={[
        { id: "t", kind: "trust", cwd: "/r", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } },
        { id: "a", kind: "approval", tool: "Edit", detail: "src/app.ts", rule: null },
        {
          id: "q",
          kind: "question",
          questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
        },
      ]}
      subagents={{ list: [agent], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c }}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}
const box = () => screen.getByLabelText("Message Claude") as HTMLTextAreaElement;

describe("ChatColumn", () => {
  it("offers an approval's Review this turn, which asks for the session's Review tab", () => {
    const { onReview } = column();
    fireEvent.click(screen.getByRole("button", { name: "Review this turn" }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("shows the header, the conversation with its cards, the subagents and the draft, and sends it", () => {
    const { send } = column();
    for (const text of [
      "~/project",
      "Map this folder",
      "Load this folder's settings?",
      "Which page first?",
      "1 agent running",
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(box().value).toBe("next");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith("next");
  });

  it("answers a card with its id", () => {
    const { answer } = column();
    fireEvent.click(screen.getByRole("button", { name: /^Trust and load/ }));
    expect(answer).toHaveBeenCalledWith("t", { trusted: true });
  });

  it("stops the turn on Escape only while Claude works", () => {
    const idle = column();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(idle.stop).not.toHaveBeenCalled();
    cleanup();
    const busy = column({ busy: true });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(busy.stop).toHaveBeenCalled();
  });

  it("takes no input while the session isn't live", () => {
    column({ live: false });
    expect(box().disabled).toBe(true);
  });
});
