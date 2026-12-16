// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewView } from "../src/renderer/review/ReviewView.js";
import type { ReviewScope } from "../src/review.js";

afterEach(cleanup);

describe("the Review tab asked for from the chat", () => {
  it("switches to This turn on each ask, and stays on the user's scope otherwise", async () => {
    const diff = vi.fn((_id: string, _scope: ReviewScope) => Promise.resolve([]));
    const view = (turnAsked: number) => (
      <ReviewView
        sessionId="1"
        diff={diff}
        reviewed={() => Promise.resolve()}
        send={() => {}}
        lines={() => Promise.resolve([])}
        turnAsked={turnAsked}
      />
    );
    const { rerender } = render(view(0));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "review"));
    rerender(view(1));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "turn"));
    expect(screen.getByRole("button", { name: "This turn" }).getAttribute("aria-pressed")).toBe("true");
  });
});
