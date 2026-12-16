// @vitest-environment jsdom
import type { Card, CardAnswer } from "@kladler/core/protocol";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import type { Waiting } from "../src/needs-you.js";
import { NeedsYou, shownCard, summaryOf } from "../src/renderer/needs-you/NeedsYou.js";
import { OUTBOX_MS, useOutbox } from "../src/renderer/needs-you/outbox.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const trust: Waiting = {
  sessionId: "1",
  card: {
    id: "t",
    kind: "trust",
    cwd: "/r",
    settings: { files: [".claude/settings.json"], hooks: [], mcpServers: [], unreadable: [] },
  },
};
const approval: Waiting = {
  sessionId: "2",
  card: { id: "a", kind: "approval", tool: "Bash", detail: "ls", rule: null },
};
const name = (id: string) => `session ${id}`;

function view(queue: Waiting[], sending: Waiting[] = []) {
  const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn() };
  render(<NeedsYou queue={queue} sending={sending} said="" open={null} sessionName={name} {...props} />);
  return props;
}

describe("Needs you", () => {
  it("opens the oldest card and folds the rest to a row that opens it", () => {
    const { onOpen } = view([trust, approval]);
    expect(screen.getByRole("region", { name: "Load this folder's settings?" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Approve Bash?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Approve Bash\?\s*session 2/ }));
    expect(onOpen).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onOpen).toHaveBeenLastCalledWith("a");
  });

  it("puts an answer in the outbox", () => {
    const { answer } = view([trust]);
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(answer).toHaveBeenCalledWith(trust, { trusted: true });
  });

  it("folds an answer in the outbox to a Sending row that Undo or U takes back", () => {
    const { undo } = view([approval], [trust]);
    expect(screen.getByText("Sending · session 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    fireEvent.keyDown(window, { key: "u" });
    expect(undo.mock.calls).toEqual([["t"], ["t"]]);
  });

  it("says when nothing waits", () => {
    view([]);
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
  });

  it("shows the picked card while it waits, else the oldest, which is where ⌘J goes on from", () => {
    expect(shownCard([trust, approval], "a")).toBe(approval);
    expect(shownCard([trust, approval], null)).toBe(trust);
    expect(shownCard([trust, approval], "answered")).toBe(trust);
    expect(shownCard([], null)).toBeUndefined();
  });

  it("folds a card to what it asks", () => {
    const question: Card = {
      id: "q",
      kind: "question",
      questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
    };
    expect([trust.card, approval.card, question].map(summaryOf)).toEqual([
      "Load this folder's settings?",
      "Approve Bash?",
      "Which page first?",
    ]);
  });
});

describe("the outbox", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  function outbox(queue: Waiting[], ok: boolean | Error = true) {
    const send = vi.fn(async (_item: Waiting, _a: CardAnswer) => {
      if (ok instanceof Error) throw ok;
      return ok;
    });
    const onFailure = vi.fn();
    const hook = renderHook(({ q }) => useOutbox(q, send, name, onFailure), { initialProps: { q: queue } });
    return { hook, send, onFailure };
  }
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it("holds an answer 8s, then sends it and keeps its card hidden until main's queue drops it", async () => {
    const { hook, send } = outbox([trust, approval]);
    act(() => hook.result.current.put(trust, { trusted: true }));
    expect(hook.result.current.said).toBe("Your answer goes to session 1 in 8 seconds. U undoes it.");
    expect(hook.result.current.waiting).toEqual([approval]);
    await wait(OUTBOX_MS - 1);
    expect(send).not.toHaveBeenCalled();
    await wait(1);
    expect(send).toHaveBeenCalledWith(trust, { trusted: true });
    expect(hook.result.current.said).toBe("Answered in session 1.");
    expect(hook.result.current.pending).toEqual([]);
    expect(hook.result.current.waiting).toEqual([approval]);
    hook.rerender({ q: [approval] });
    expect(hook.result.current.waiting).toEqual([approval]);
  });

  it("takes an answer back, which never leaves", async () => {
    const { hook, send } = outbox([trust]);
    act(() => hook.result.current.put(trust, { trusted: true }));
    let reopened = false;
    act(() => {
      reopened = hook.result.current.undo("t");
    });
    expect(reopened).toBe(true);
    expect(hook.result.current.waiting).toEqual([trust]);
    await wait(OUTBOX_MS);
    expect(send).not.toHaveBeenCalled();
  });

  it("drops a held answer whose card left the queue, and says so", async () => {
    const { hook, send, onFailure } = outbox([trust]);
    act(() => hook.result.current.put(trust, { trusted: true }));
    hook.rerender({ q: [] });
    const why = "Not sent: the card in session 1 closed before your answer left.";
    expect(onFailure).toHaveBeenCalledWith(why);
    expect(hook.result.current.said).toBe(why);
    await wait(OUTBOX_MS);
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the card again with why, when main didn't take the answer", async () => {
    const { hook, onFailure } = outbox([trust], false);
    act(() => hook.result.current.put(trust, { trusted: true }));
    await wait(OUTBOX_MS);
    const why = "Not sent: the card in session 1 was already answered or closed.";
    expect(onFailure).toHaveBeenCalledWith(why);
    expect(hook.result.current.waiting).toEqual([trust]);
  });

  it("says why when main could not send the answer", async () => {
    const { hook, onFailure } = outbox([trust], new Error("Klådler got an answer it can't read."));
    act(() => hook.result.current.put(trust, { trusted: true }));
    await wait(OUTBOX_MS);
    expect(onFailure).toHaveBeenCalledWith("Not sent: Klådler got an answer it can't read.");
  });

  it("sends what is held when the window closes", () => {
    const { hook, send } = outbox([trust]);
    act(() => hook.result.current.put(trust, { trusted: true }));
    window.dispatchEvent(new Event("pagehide"));
    expect(send).toHaveBeenCalledWith(trust, { trusted: true });
  });
});
