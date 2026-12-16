// @vitest-environment jsdom
import type { SessionMatch, StoredSession } from "@kladler/core/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HistoryBridge } from "../src/ipc.js";
import { HistoryView, historyRows } from "../src/renderer/history/HistoryView.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = Date.UTC(2026, 11, 16, 12);
const stored = (n: number, title: string, cwd: string, hoursAgo: number): StoredSession => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2${n}`,
  title,
  cwd,
  lastModified: NOW - hoursAgo * 3_600_000,
  gitBranch: n === 1 ? "main" : null,
});
const sessions = [
  stored(1, "Fix the Safari export button", "/Users/snuffish/Projects/kladler", 2),
  stored(2, "Tidy the dotfiles", "/Users/snuffish/dotfiles", 30),
];

/** History's side of the preload bridge: main and Claude Code's files are across the process boundary. */
function fakeHistory(matches: SessionMatch[] = []): HistoryBridge & { searched: string[] } {
  const searched: string[] = [];
  return {
    searched,
    list: vi.fn(async () => sessions),
    search: vi.fn(async (query: string) => {
      searched.push(query);
      return matches;
    }),
    reopen: vi.fn(async () => "3"),
    continueFrom: vi.fn(async () => "4"),
  };
}

const names = () => [...document.querySelectorAll(".kd-history-name")].map((n) => n.textContent);

describe("History", () => {
  it("keeps the sessions whose title, folder or transcript holds the query", () => {
    const match = { sessionId: sessions[1]?.sessionId ?? "", snippet: "…export the dotfiles…" };
    expect(historyRows(sessions, "", []).map((r) => r.session.title)).toEqual([
      "Fix the Safari export button",
      "Tidy the dotfiles",
    ]);
    expect(historyRows(sessions, "KLADLER", []).map((r) => r.session.title)).toEqual(["Fix the Safari export button"]);
    expect(historyRows(sessions, "zsh", [match])).toEqual([{ session: sessions[1], snippet: "…export the dotfiles…" }]);
  });

  it("lists past sessions newest first with folder, branch and age, and reopens one", async () => {
    const history = fakeHistory();
    const onReopened = vi.fn();
    render(<HistoryView history={history} mac now={NOW} onReopened={onReopened} />);
    await waitFor(() => expect(names()).toEqual(["Fix the Safari export button", "Tidy the dotfiles"]));
    const first = screen.getByRole("button", { name: /Fix the Safari export button/ });
    expect(first.textContent).toContain("kladler · main · 2h");
    expect(first.textContent).toContain("~/Projects/kladler");
    fireEvent.click(first);
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("3"));
    expect(history.reopen).toHaveBeenCalledWith(sessions[0]?.sessionId);
  });

  it("searches the transcripts once typing pauses and shows where the words were", async () => {
    vi.useFakeTimers();
    const history = fakeHistory([{ sessionId: sessions[1]?.sessionId ?? "", snippet: "…brew install zsh…" }]);
    render(<HistoryView history={history} mac now={NOW} onReopened={vi.fn()} />);
    await act(async () => {});
    const find = screen.getByRole("searchbox", { name: "Search titles and transcripts" });
    fireEvent.change(find, { target: { value: "z" } });
    fireEvent.change(find, { target: { value: "zsh" } });
    expect(names()).toEqual([]);
    expect(screen.getByText("No session matches “zsh”.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(history.searched).toEqual(["zsh"]);
    expect(names()).toEqual(["Tidy the dotfiles"]);
    expect(screen.getByText("…brew install zsh…")).toBeTruthy();
  });

  it("continues a past session in a new one with its button or ⌘↵", async () => {
    const history = fakeHistory();
    const onReopened = vi.fn();
    render(<HistoryView history={history} mac now={NOW} onReopened={onReopened} />);
    const row = await screen.findByRole("button", { name: /Tidy the dotfiles/ });
    fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    await waitFor(() => expect(onReopened).toHaveBeenCalledWith("4"));
    const buttons = screen.getAllByRole("button", { name: /^Continue in a new session/ });
    expect(buttons[0]?.textContent).toBe("Continue in a new session⌘↵");
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(history.continueFrom).toHaveBeenCalledTimes(2));
    expect(vi.mocked(history.continueFrom).mock.calls).toEqual([[sessions[1]?.sessionId], [sessions[0]?.sessionId]]);
    expect(history.reopen).not.toHaveBeenCalled();
  });

  it("says why a session can't be reopened, and stays", async () => {
    const history = fakeHistory();
    history.reopen = vi.fn(async () => {
      throw new Error("That session is no longer in Claude Code's history");
    });
    const onReopened = vi.fn();
    render(<HistoryView history={history} mac now={NOW} onReopened={onReopened} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tidy the dotfiles/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't reopen the session: That session is no longer in Claude Code's history",
    );
    expect(onReopened).not.toHaveBeenCalled();
  });
});
