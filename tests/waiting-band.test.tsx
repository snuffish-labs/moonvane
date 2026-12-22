// @vitest-environment jsdom
import type { ApprovalCard } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WaitingBand } from "../src/renderer/chat/WaitingBand.js";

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
    const props = { since: undefined, answer, onReview: vi.fn(), onHandOff: vi.fn() };
    const { container, rerender } = render(<WaitingBand {...props} cards={[first, second]} />);
    return { answer, container, next: () => rerender(<WaitingBand {...props} cards={[second]} />) };
  }
  const allow = (detail: number) => fireEvent.click(screen.getByRole("button", { name: "Allow" }), { detail });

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

  it("shows the next card from its top when the last one was scrolled", () => {
    const { container, next } = band();
    const slot = container.querySelector(".kd-band-slot") as HTMLElement;
    slot.scrollTop = 120;
    next();
    expect(slot.scrollTop).toBe(0);
  });
});
