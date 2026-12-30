// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { ApprovalCard } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WaitingBand } from "../../../src/renderer/chat/WaitingBand.js";
import { sending } from "../../helpers/held.js";

const approval = (id: string, detail: string): ApprovalCard => ({
  id,
  kind: "approval",
  tool: "Bash",
  detail,
  rule: null,
});
const first = approval("1", "npm test");
const second = approval("2", "rm -rf build");

describe("WaitingBand", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function band() {
    const answer = vi.fn();
    const compact = vi.fn();
    const props = {
      since: undefined,
      answer,
      onReview: vi.fn(),
      onHandOff: vi.fn(),
      childId: "phase 2",
      children: (
        <button type="button" onClick={compact}>
          Compact instead
        </button>
      ),
    };
    const { container, rerender } = render(<WaitingBand {...props} cards={[first, second]} />);
    return {
      answer,
      container,
      compact,
      next: () => rerender(<WaitingBand {...props} cards={[second]} />),
      last: (childId = props.childId) => rerender(<WaitingBand {...props} childId={childId} cards={[]} />),
    };
  }
  const allow = (detail: number) => fireEvent.click(screen.getByRole("button", { name: "Allow" }), { detail });

  it("doesn't let a double-click answer what comes after Phase done either", () => {
    const { compact, last } = band();
    last();
    act(() => vi.advanceTimersByTime(1000));
    last("opened 1493");
    fireEvent.click(screen.getByRole("button", { name: "Compact instead" }), { detail: 2 });
    expect(compact).not.toHaveBeenCalled();
  });

  it("doesn't let a double-click on Allow answer the card that takes the place of the first", () => {
    const { answer, next } = band();
    act(() => vi.advanceTimersByTime(1000));
    allow(1);
    expect(answer).toHaveBeenCalledTimes(1);
    next();
    allow(2);
    expect(answer).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(500));
    allow(1);
    expect(answer).toHaveBeenLastCalledWith("2", { decision: "allow" });
  });

  it("doesn't let a double-click on Allow pick a way on from Phase done", () => {
    const { compact, last } = band();
    last();
    const button = screen.getByRole("button", { name: "Compact instead" });
    fireEvent.click(button, { detail: 2 });
    expect(compact).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(500));
    fireEvent.click(button, { detail: 1 });
    expect(compact).toHaveBeenCalledTimes(1);
  });

  it("shows the next card from its top when the last one was scrolled", () => {
    const { container, next } = band();
    const slot = container.querySelector(".kd-band-slot") as HTMLElement;
    slot.scrollTop = 120;
    next();
    expect(slot.scrollTop).toBe(0);
  });

  describe("⌘↵ on an approval", () => {
    /** The band over a message box, and another session's box beside them. */
    function chat(over: Partial<Parameters<typeof WaitingBand>[0]> = {}) {
      const answer = vi.fn();
      const props = { since: undefined, answer, onReview: vi.fn(), onHandOff: vi.fn(), childId: "", children: null };
      render(
        <>
          <div className="kd-column">
            <WaitingBand {...props} cards={[first]} keys {...over} />
            <div className="kd-composer">
              <textarea aria-label="Message Claude" />
            </div>
          </div>
          <div className="kd-column">
            <div className="kd-composer">
              <textarea aria-label="Another session" />
            </div>
          </div>
          <textarea aria-label="A note" />
        </>,
      );
      act(() => vi.advanceTimersByTime(1000));
      return answer;
    }
    const press = (on: Element | Window = window, more = {}) =>
      fireEvent.keyDown(on, { key: "Enter", ctrlKey: true, ...more });
    const field = (name: string) => screen.getByRole("textbox", { name });
    const allowed = ["1", { decision: "allow" }];

    it("allows it from anywhere and while you write, and Allow shows the key", () => {
      const answer = chat();
      expect(screen.getByRole("button", { name: /^Allow/ }).textContent).toBe("AllowCtrl↵");
      press();
      press(field("Message Claude"));
      expect(answer.mock.calls).toEqual([allowed, allowed]);
    });

    it("leaves the key to other fields, a held press and an unfinished word", () => {
      const answer = chat();
      press(field("Another session"));
      press(field("A note"));
      press(field("Message Claude"), { repeat: true });
      press(field("Message Claude"), { isComposing: true });
      expect(answer).not.toHaveBeenCalled();
    });

    it("takes only ⌘↵ on a Mac, where Ctrl+Enter still adds a line", () => {
      const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
      const answer = chat();
      expect(press(field("Message Claude"))).toBe(true);
      expect(answer).not.toHaveBeenCalled();
      expect(press(field("Message Claude"), { ctrlKey: false, metaKey: true })).toBe(false);
      expect(answer).toHaveBeenCalledOnce();
      agent.mockRestore();
    });

    it("waits until the card has stood long enough to be read", () => {
      const answer = vi.fn();
      const props = { since: undefined, answer, onReview: vi.fn(), onHandOff: vi.fn(), childId: "", children: null };
      render(<WaitingBand {...props} cards={[first]} keys />);
      press();
      expect(answer).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(500));
      press();
      expect(answer).toHaveBeenCalledOnce();
    });

    it("has no key in a session you aren't at, while Deny's note is open or once it is answered in Needs you", () => {
      const quiet = chat({ keys: false });
      expect(screen.getByRole("button", { name: "Allow" })).toBeTruthy();
      press();
      expect(quiet).not.toHaveBeenCalled();
      cleanup();
      const denying = chat();
      fireEvent.click(screen.getByRole("button", { name: "Deny…" }));
      press();
      press(field("Message Claude"));
      expect(denying).not.toHaveBeenCalled();
      cleanup();
      const answered = chat({ held: sending(first) });
      press();
      expect(answered).not.toHaveBeenCalled();
    });

    it("has to stand its unread time again when you come to its session", () => {
      const answer = vi.fn();
      const props = { since: undefined, answer, onReview: vi.fn(), onHandOff: vi.fn(), childId: "", children: null };
      const { rerender } = render(<WaitingBand {...props} cards={[first]} />);
      act(() => vi.advanceTimersByTime(5000));
      rerender(<WaitingBand {...props} cards={[first]} keys />);
      press();
      expect(answer).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(500));
      press();
      expect(answer).toHaveBeenCalledOnce();
    });

    it("allows nothing while a pane over the chat hides the card", () => {
      const answer = chat();
      const seen = vi.fn(() => false);
      Object.assign(screen.getByRole("button", { name: /^Allow/ }), { checkVisibility: seen });
      press();
      expect(seen).toHaveBeenCalled();
      expect(answer).not.toHaveBeenCalled();
    });

    it("answers no other kind of card", () => {
      const answer = chat({ cards: [{ id: "c", kind: "compact" }] });
      press();
      expect(answer).not.toHaveBeenCalled();
    });
  });
});
