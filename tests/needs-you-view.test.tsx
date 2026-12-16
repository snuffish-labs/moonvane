// @vitest-environment jsdom
import type { Card } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import type { Waiting } from "../src/needs-you.js";
import { NeedsYou, shownCard, summaryOf } from "../src/renderer/needs-you/NeedsYou.js";

afterEach(cleanup);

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

function view(queue: Waiting[], ok: boolean | Error = true) {
  const onOpen = vi.fn();
  const answer = vi.fn(async () => {
    if (ok instanceof Error) throw ok;
    return ok;
  });
  render(<NeedsYou queue={queue} open={null} onOpen={onOpen} answer={answer} sessionName={(id) => `session ${id}`} />);
  return { onOpen, answer };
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

  it("answers in the card's session and announces it", async () => {
    const { answer } = view([trust]);
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(answer).toHaveBeenCalledWith(trust, { trusted: true });
    expect(await screen.findByText("Answered in session 1.")).toBeTruthy();
  });

  it("says so when the card was answered elsewhere first", async () => {
    view([trust], false);
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(await screen.findByText("Not sent: the card in session 1 was already answered or closed.")).toBeTruthy();
  });

  it("says why when main could not send the answer", async () => {
    view([trust], new Error("Klådler got an answer it can't read."));
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(await screen.findByText("Not sent: Klådler got an answer it can't read.")).toBeTruthy();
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
