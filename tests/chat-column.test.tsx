// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ChatSlotProps } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ChatColumn } from "../src/renderer/chat/ChatColumn.js";

afterEach(cleanup);

function column(props: Partial<ChatSlotProps> = {}) {
  const handlers = { setDraft: vi.fn(), send: vi.fn(), stop: vi.fn(), attach: vi.fn(), removeAttachment: vi.fn() };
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
      cards={<p>A question card</p>}
      subagents={<p>Two subagents</p>}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}
const box = () => screen.getByLabelText("Message Claude") as HTMLTextAreaElement;

describe("ChatColumn", () => {
  it("shows the header, the conversation with its cards, the subagents and the draft, and sends it", () => {
    const { send } = column();
    for (const text of ["~/project", "Map this folder", "A question card", "Two subagents"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(box().value).toBe("next");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith("next");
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
