// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeLine, commentOnLine } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";
import type { ReviewScope } from "../../../src/main/sessions/review.js";
import { type ReviewAsk, ReviewView } from "../../../src/renderer/review/ReviewView.js";

afterEach(cleanup);

const diff = vi.fn((_id: string, _scope: ReviewScope) => Promise.resolve<FileDiff[]>([]));

function view(ask: ReviewAsk | null, onAskShown = vi.fn(), approvalWaiting: string | null = null) {
  return (
    <ReviewView
      sessionId="1"
      diff={diff}
      reviewed={() => Promise.resolve()}
      send={() => {}}
      lines={() => Promise.resolve([])}
      revert={() => Promise.resolve()}
      open={() => Promise.resolve()}
      ask={ask}
      onAskShown={onAskShown}
      approvalWaiting={approvalWaiting}
    />
  );
}

describe("the Review tab asked for from the chat", () => {
  it("switches to This turn when asked, and says it did so the ask is used once", async () => {
    const shown = vi.fn();
    const { rerender } = render(view(null, shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "review"));
    expect(shown).not.toHaveBeenCalled();
    rerender(view("turn", shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "turn"));
    expect(screen.getByRole("button", { name: "This turn" }).getAttribute("aria-pressed")).toBe("true");
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("switches to Since I looked when the session's row asks", async () => {
    render(view("looked"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "looked"));
    expect(screen.getByRole("button", { name: "Since I looked" }).getAttribute("aria-pressed")).toBe("true");
    // Nothing since then: the whole session is one press away, as from the other narrow scopes.
    const whole = await screen.findAllByRole("button", { name: "Whole session" });
    expect(whole).toHaveLength(2);
    fireEvent.click(whole[1] as HTMLElement);
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
  });

  it("switches to Branch vs main when a finished plan asks, or to the session when the work is on main itself", async () => {
    const file = { path: "a.ts", status: "added" as const, binary: false, added: 1, removed: 0, blob: "1", hunks: [] };
    diff.mockResolvedValue([file]);
    render(view("branch"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "branch"));
    const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect(pressed("Branch vs main")).toBe("true");
    cleanup();
    diff.mockResolvedValue([]);
    render(view("branch"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
    expect(pressed("Whole session")).toBe("true");
  });

  it("switches to Branch vs main for a file the session's work would conflict in", async () => {
    render(view({ path: "src/needs-you.ts", branch: true }));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "branch"));
    expect(screen.getByRole("button", { name: "Branch vs main" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("switches to Not committed when an empty session asks, and keeps a comment being typed when asked again", async () => {
    const line = { kind: "add" as const, text: "a", new: 1 };
    const hunk = { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "", lines: [line] };
    const file = { path: "a.ts", status: "added" as const, binary: false, added: 1, removed: 0, blob: "1" };
    diff.mockResolvedValue([{ ...file, hunks: [hunk] }]);
    const { rerender } = render(view("uncommitted"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "uncommitted"));
    expect(screen.getByRole("button", { name: "Not committed" }).getAttribute("aria-pressed")).toBe("true");
    rerender(view(null));
    await waitFor(() => expect(codeLine(1)).toBeTruthy());
    commentOnLine(1);
    const comment = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Comment on/ });
    fireEvent.change(comment, { target: { value: "Why?" } });
    const read = diff.mock.calls.length;
    rerender(view("uncommitted"));
    await waitFor(() => expect(diff.mock.calls.length).toBeGreaterThan(read));
    await act(async () => {});
    expect(comment.isConnected).toBe(true);
    expect(comment.value).toBe("Why?");
    diff.mockResolvedValue([]);
  });

  it("shows the file a mockup asked for among all the session changed, reading them again", async () => {
    const file = (path: string): FileDiff => ({
      path,
      status: "modified",
      binary: false,
      added: 0,
      removed: 0,
      blob: null,
      hunks: [],
    });
    const { rerender } = render(view({ path: "gone.ts" }));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
    rerender(view(null));
    await screen.findByText(/No changes in this scope/);

    // Changed since that read, so only a new one can show it.
    diff.mockResolvedValue([file("src/a.ts"), file("src/b.ts")]);
    rerender(view({ path: "src/b.ts" }));
    rerender(view(null));
    const shown = await screen.findByRole("article", { name: "src/b.ts" });
    await waitFor(() => expect(document.activeElement).toBe(shown));

    // Asked again in the same scope, the diffs stay while they are read, and with them what was typed.
    diff.mockReturnValue(new Promise(() => {}));
    rerender(view({ path: "src/a.ts" }));
    expect(document.activeElement).toBe(screen.getByRole("article", { name: "src/a.ts" }));
    expect(screen.getByRole("article", { name: "src/b.ts" })).toBe(shown);
    diff.mockResolvedValue([]);
  });

  it("says an approval still waits in the chat, which the verdict doesn't answer", () => {
    render(view(null, vi.fn(), "Edit"));
    expect(screen.getByRole("status").textContent).toContain("Approve Edit? is still waiting in the chat.");
  });
});
