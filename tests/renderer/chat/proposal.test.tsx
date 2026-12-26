// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { ProposalCard } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProposedSessions } from "../../../src/renderer/chat/Proposal.js";
import { WaitingBand } from "../../../src/renderer/chat/WaitingBand.js";

let made = 0;
/** A card of its own each time: what you edited is kept by the card's id. */
const proposal = (more: Partial<ProposalCard> = {}): ProposalCard => ({
  ...{ id: `p${++made}`, kind: "proposal", mode: null, model: null },
  sessions: [
    {
      folder: "/work/shop-web",
      name: "#4211 Date filter",
      brief: "Fix the date filter.",
      branch: "lanes/4211",
      owns: "reports/filters",
    },
    {
      folder: "/work/shop-web",
      name: "#4215 Report export",
      brief: "Add a PDF export.",
      branch: "lanes/4215",
      owns: "reports/export",
    },
  ],
  ...more,
});

/** The chat's two halves: the list in the turn, and the band under it. */
function chat(card: ProposalCard, keys = true) {
  const answer = vi.fn();
  const stop = vi.fn();
  const view = (shown: ProposalCard) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the view that stops the turn on Esc.
    <div onKeyDown={(e) => e.key === "Escape" && stop()}>
      <ProposedSessions card={shown} />
      <WaitingBand
        childId=""
        cards={[shown]}
        since={undefined}
        answer={answer}
        keys={keys}
        onReview={vi.fn()}
        onHandOff={vi.fn()}
      >
        {null}
      </WaitingBand>
    </div>
  );
  const { rerender } = render(view(card));
  act(() => vi.advanceTimersByTime(1000));
  return { answer, stop, again: (next: ProposalCard) => rerender(view(next)) };
}
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (init: KeyboardEventInit, on: Element | Window = window) => fireEvent.keyDown(on, init);
const enter = { key: "Enter", metaKey: true };

describe("a coordinator's proposal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel", userAgent: "Macintosh" });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("lists each session in the turn, and the band says what they run with and offers no Deny", () => {
    chat(proposal({ mode: "acceptEdits" }));
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("#4211 Date filter Fix the date filter.owns reports/filters · branch lanes/4211"),
      expect.stringContaining("#4215 Report export Add a PDF export.owns reports/export · branch lanes/4215"),
    ]);
    const band = screen.getByRole("region", { name: "Start 2 sessions?" });
    expect(band.textContent).toContain("The coordinator is waiting for you");
    expect(band.textContent).toContain("Each gets its own worktree of ");
    expect(band.textContent).toContain(
      "in Accept edits mode on your default model, as you picked. Each commits its work on its own branch. Nothing is pushed.",
    );
    expect(band.textContent).not.toContain("queue");
    expect([...band.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Edit a briefE",
      "Start 2 sessions⌘↵",
    ]);
  });

  it("says which ones don't commit, where you said so", () => {
    const [filter, report] = proposal().sessions;
    if (!filter || !report) throw new Error("no sessions");
    const terms = () => document.querySelector(".kd-proposal-terms")?.textContent;
    chat(proposal({ sessions: [filter, { ...report, uncommitted: true }] }));
    expect(terms()).toContain(
      "Each commits its work on its own branch, but not #4215, as you said. Nothing is pushed.",
    );
    cleanup();
    chat(proposal({ sessions: [{ ...filter, uncommitted: true }] }));
    expect(terms()).toContain("as you picked. It leaves its work uncommitted, as you said.");
  });

  it("names each folder its sessions go to, and on each row which, once there are two", () => {
    chat(proposal());
    expect(screen.getByRole("list").textContent).not.toContain(" · in ");
    cleanup();
    const [filter, report] = proposal().sessions;
    if (!filter || !report) throw new Error("No sessions");
    chat(proposal({ sessions: [filter, { ...report, folder: "/work/shop-api" }, filter] }));
    expect(screen.getAllByRole("listitem").map((li) => li.textContent?.split(" · ").at(-1))).toEqual([
      expect.stringContaining("in /work/shop-web"),
      expect.stringContaining("in /work/shop-api"),
      expect.stringContaining("in /work/shop-web"),
    ]);
    const band = screen.getByRole("region", { name: "Start 3 sessions?" });
    expect(band.textContent).toContain("its own worktree of /work/shop-web or /work/shop-api, in ");
  });

  it("says that more than may run at a time wait in a queue", () => {
    chat(proposal({ atATime: 3 }));
    expect(screen.getByText(/3 sessions run at a time\. One without a free place waits in a queue\.$/)).toBeTruthy();
    cleanup();
    chat(proposal({ atATime: 1 }));
    expect(screen.getByText(/One session runs at a time\./)).toBeTruthy();
  });

  it("says until when they wait while the 5-hour window lets no new session start", () => {
    const waitsUntil = new Date().setHours(15, 0, 0, 0);
    const at = new Date(waitsUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    chat(proposal({ waitsUntil }));
    expect(
      screen.getByText(
        (words) =>
          words.includes(`No new session starts until the 5-hour window resets at ${at}, so they wait in a queue.`),
        { selector: "p" },
      ),
    ).toBeTruthy();
  });

  it("says that they wait for a new day once its dollars are spent, and all they wait for in one order", () => {
    const terms = () => document.querySelector(".kd-proposal-terms")?.textContent;
    chat(proposal({ spentToday: 30 }));
    expect(terms()).toMatch(
      /No new session starts until the day ends, as \$30 is spent today, so they wait in a queue\.$/,
    );
    cleanup();
    chat(proposal({ atATime: 3, spentToday: 30, waitsUntil: new Date().setHours(15, 0, 0, 0) }));
    expect(terms()).toMatch(
      /3 sessions run at a time\. .+ until the day ends, as \$30 is spent today, and the 5-hour window resets at .+, so they wait in a queue\.$/,
    );
  });

  it("starts with ⌘↵ from anywhere, once, and only in the shown session", () => {
    const card = proposal();
    const { answer } = chat(card);
    press({ ...enter, repeat: true });
    expect(answer).not.toHaveBeenCalled();
    press(enter);
    expect(answer.mock.calls).toEqual([[card.id, { start: ["Fix the date filter.", "Add a PDF export."] }]]);
    cleanup();
    const hidden = chat(proposal(), false);
    press(enter);
    press({ key: "e" });
    expect(hidden.answer).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("edits a brief with E, shows it in the list, and starts with it from the box", () => {
    const card = proposal();
    const { answer, stop } = chat(card);
    press({ key: "e" });
    const box = screen.getByRole("textbox", { name: "#4211 Date filter" });
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: "Fix it, with a test." } });
    expect(screen.getAllByRole("listitem")[0]?.textContent).toContain("Fix it, with a test.");
    // Esc leaves the boxes and not the turn, which would close the card.
    press({ key: "Escape" }, box);
    expect(stop).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    // As the button says, also with the focus elsewhere.
    fireEvent.click(button(/^Edit a brief/));
    press({ key: "Escape" }, screen.getByRole("list"));
    expect(stop).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    press({ key: "Escape" }, screen.getByRole("list"));
    expect(stop).toHaveBeenCalledTimes(1);
    fireEvent.click(button(/^Edit a brief/));
    press(enter, screen.getByRole("textbox", { name: "#4215 Report export" }));
    expect(answer.mock.calls).toEqual([[card.id, { start: ["Fix it, with a test.", "Add a PDF export."] }]]);
  });

  it("can't start with an empty brief, nor while it already starts", () => {
    const card = proposal();
    const { answer, again } = chat(card);
    press({ key: "e" });
    const box = screen.getByRole("textbox", { name: "#4211 Date filter" });
    fireEvent.change(box, { target: { value: " " } });
    press(enter, box);
    expect(button(/^Start/).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Fix it." } });
    expect(button(/^Start/).disabled).toBe(false);
    again({ ...card, starting: true });
    press(enter);
    expect(button(/^Start/).disabled).toBe(true);
    expect(answer).not.toHaveBeenCalled();
  });

  it("says why nothing started, and still offers Start with what you wrote", () => {
    const card = proposal();
    const { answer, again } = chat(card);
    press({ key: "e" });
    fireEvent.change(screen.getByRole("textbox", { name: "#4211 Date filter" }), { target: { value: "Fix it." } });
    again({ ...card, problem: "There is already a branch lanes/4211." });
    expect(screen.getByRole("alert").textContent).toBe("Nothing started. There is already a branch lanes/4211.");
    fireEvent.click(button(/^Start/));
    expect(answer).toHaveBeenCalledWith(card.id, { start: ["Fix it.", "Add a PDF export."] });
  });

  it("ignores Escape while a menu is open", () => {
    const card = proposal();
    chat(card);
    press({ key: "e" });
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    fireEvent.keyDown(window, { key: "Escape" });
    menu.remove();
    expect(screen.getByRole("textbox", { name: "#4211 Date filter" })).toBeTruthy();
  });
});
