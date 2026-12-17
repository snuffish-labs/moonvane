// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewView } from "../src/renderer/review/ReviewView.js";
import type { ReviewScope } from "../src/review.js";

afterEach(cleanup);

const diff = vi.fn((_id: string, _scope: ReviewScope) => Promise.resolve([]));

function view(askTurn: boolean, onTurnShown = vi.fn(), approvalWaiting: string | null = null) {
  return (
    <ReviewView
      sessionId="1"
      diff={diff}
      reviewed={() => Promise.resolve()}
      send={() => {}}
      lines={() => Promise.resolve([])}
      revert={() => Promise.resolve()}
      open={() => Promise.resolve()}
      askTurn={askTurn}
      onTurnShown={onTurnShown}
      approvalWaiting={approvalWaiting}
    />
  );
}

describe("the Review tab asked for from the chat", () => {
  it("switches to This turn when asked, and says it did so the ask is used once", async () => {
    const shown = vi.fn();
    const { rerender } = render(view(false, shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "review"));
    expect(shown).not.toHaveBeenCalled();
    rerender(view(true, shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "turn"));
    expect(screen.getByRole("button", { name: "This turn" }).getAttribute("aria-pressed")).toBe("true");
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("says an approval still waits in the chat, which the verdict doesn't answer", () => {
    render(view(false, vi.fn(), "Edit"));
    expect(screen.getByRole("status").textContent).toContain("Approve Edit? is still waiting in the chat.");
  });
});
