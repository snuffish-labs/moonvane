// @vitest-environment jsdom
import type { UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ChatColumn } from "../src/renderer/chat/ChatColumn.js";
import type { EmptyActions } from "../src/renderer/chat/EmptySession.js";
import type { ChatSlotProps } from "../src/renderer/session/types.js";

afterEach(cleanup);

const subagents: ChatSlotProps["subagents"] = {
  list: [],
  stop: undefined,
  note: vi.fn(),
  noteSent: null,
  overlay: (c) => c,
};

const others = {
  send: vi.fn(),
  stop: vi.fn(),
  sendQueuedNow: vi.fn(),
  attach: vi.fn(),
  removeAttachment: vi.fn(),
  replaceAttachment: vi.fn(),
  answer: vi.fn(),
  onReview: vi.fn(),
  onOpenHandoff: vi.fn(),
  askPhase: vi.fn(),
  onWriteHandoff: vi.fn(),
  onStop: vi.fn(),
  watchPhases: () => () => {},
  watchWaits: () => () => {},
};

/** The chat, its draft held as the session view does. */
function Chat({ messages, live, empty }: Pick<ChatSlotProps, "messages" | "live"> & { empty: EmptyActions }) {
  const [draft, setDraft] = useState("");
  return (
    <ChatColumn
      {...others}
      messages={messages}
      busy={false}
      working={false}
      queued={[]}
      live={live}
      stopped={false}
      draft={draft}
      setDraft={setDraft}
      rewind={undefined}
      commands={[]}
      history={[]}
      attachments={[]}
      focusSignal={0}
      cards={[]}
      subagents={subagents}
      handoff={undefined}
      onItsOwn={false}
      errors={[]}
      empty={empty}
    />
  );
}

/** An empty session; `start` gives it its first message. */
function empty() {
  const actions = { cwd: "/Users/me/work/shop-web" };
  const hi: UIMessage = { id: "u", role: "user", parts: [{ type: "text", content: "Hi" }] };
  const view = render(<Chat messages={[]} live empty={actions} />);
  return { start: () => view.rerender(<Chat messages={[hi]} live empty={actions} />) };
}
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Claude");

describe("an empty session", () => {
  it("fills the message box from a starter and puts the focus there, ready to go on writing", () => {
    empty();
    fireEvent.click(screen.getByRole("button", { name: /Help me debug/ }));
    expect(box().value).toBe("Help me trace why ");
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe(box().value.length);
  });

  it("keeps the message box, its draft and its focus when the first message makes it a chat", () => {
    const { start } = empty();
    const before = box();
    before.focus();
    fireEvent.change(before, { target: { value: "And then" } });
    start();
    expect(screen.queryByRole("heading", { name: /What’s next/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Map this folder/ })).toBeNull();
    expect(box()).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(box().value).toBe("And then");
  });

  it("leaves the scroll to the reader until the first message, then follows the log's end", () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    const resizes = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(fn: () => void) {
          resizes.add(fn);
        }
        observe() {}
        disconnect() {}
      },
    );
    onTestFinished(() => {
      scrolled.mockRestore();
      vi.unstubAllGlobals();
    });
    const resize = () => {
      for (const fn of resizes) fn();
    };
    const { start } = empty();
    fireEvent.change(box(), { target: { value: "Round the total" } });
    resize();
    expect(scrolled).not.toHaveBeenCalled();
    start();
    expect(scrolled).toHaveBeenCalledTimes(1);
    resize();
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it("names the folder, its drawings hidden from screen readers", () => {
    empty();
    screen.getByRole("heading", { name: "What’s next in shop-web?" });
    screen.getByText("~/work/shop-web");
    for (const svg of document.querySelectorAll(".kd-sky svg, .kd-starter svg, .kd-ground"))
      expect(svg.getAttribute("aria-hidden")).toBe("true");
  });
});
