// @vitest-environment jsdom
import { sending } from "../../helpers/held.js";
import "../../helpers/setup-ui-sdk.js";
import type { ProposalCard } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProposedSessions } from "../../../src/renderer/chat/Proposal.js";
import { WaitingBand } from "../../../src/renderer/chat/WaitingBand.js";
import { bindKeys } from "../../helpers/bind-keys.js";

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
function chat(card: ProposalCard, keys = true, held = false) {
  const answer = vi.fn();
  const stop = vi.fn();
  const view = (shown: ProposalCard) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the view that stops the turn on Esc.
    <div onKeyDown={(e) => e.key === "Escape" && stop()}>
      <ProposedSessions card={shown} keys={keys} held={held} />
      <WaitingBand
        childId=""
        cards={[shown]}
        since={undefined}
        answer={answer}
        keys={keys}
        held={held ? sending(shown) : null}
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
      "in Accept edits mode on your default model, as you picked. Each commits its work on its own branch. Nothing is pushed until you say so.",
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
      "Each commits its work on its own branch, but not #4215, as you said. Nothing is pushed until you say so.",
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
    const at = new Date(waitsUntil).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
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

  describe("with a session in phases", () => {
    const inPhases = (more: Partial<ProposalCard> = {}) => {
      const card = proposal({ phaseEnd: "auto", ...more });
      const phases = [
        { name: "PDF service", steps: ["Make the PDF", "Test it"] },
        { name: "Export button", steps: ["Put it in the toolbar"] },
        { name: "Clean up", steps: [] },
      ];
      return { ...card, sessions: card.sessions.map((s, i) => (i === 1 ? { ...s, phases } : s)) };
    };
    const rows = () => screen.getAllByRole("listitem").map((li) => li.textContent);
    const terms = () => document.querySelector(".kd-proposal-terms")?.textContent;

    it("names its phases under its brief alone, and says how each next one starts", () => {
      const { again } = chat(inPhases());
      expect(rows()[0]).not.toContain("phase");
      expect(rows()[1]).toContain("3 phases: 1 PDF service · 2 Export button · 3 Clean up");
      expect(terms()).toContain(
        "#4215 runs in 3 phases, one session after another. Each starts by itself when the one before is done.",
      );
      again(inPhases({ phaseEnd: "ask" }));
      expect(terms()).toContain("When one is done, you start the next from its handoff.");
      again(proposal());
      expect(terms()).not.toContain("phase");
    });

    it("starts with the phases as you left them, without one you emptied", () => {
      const { answer } = chat(inPhases());
      press({ key: "e" });
      const box = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
      expect(box("Phase 1 of #4215 Report export").value).toBe("PDF service\nMake the PDF\nTest it");
      fireEvent.change(box("Phase 1 of #4215 Report export"), { target: { value: "PDF\n\n  Make it  " } });
      fireEvent.change(box("Phase 2 of #4215 Report export"), { target: { value: " " } });
      expect(rows()[1]).toContain("2 phases: 1 PDF · 2 Clean up");
      expect(terms()).toContain("#4215 runs in 2 phases");
      press(enter, box("Phase 3 of #4215 Report export"));
      const phases = [
        { name: "PDF", steps: ["Make it"] },
        { name: "Clean up", steps: [] },
      ];
      expect(answer.mock.calls[0]?.[1]).toEqual({
        ...{ start: ["Fix the date filter.", "Add a PDF export."], phases: [[], phases] },
      });
    });

    it("can't start with one phase left, which would be no plan", () => {
      const { answer } = chat(inPhases());
      press({ key: "e" });
      for (const n of [1, 3])
        fireEvent.change(screen.getByRole("textbox", { name: `Phase ${n} of #4215 Report export` }), {
          target: { value: "" },
        });
      expect(button(/^Start 2 sessions/).disabled).toBe(true);
      press(enter);
      expect(answer).not.toHaveBeenCalled();
    });
  });

  describe("with pictures", () => {
    const image = (number: number) => ({ number, mimeType: "image/png", data: `p${number}` });
    const pictured = (more: Partial<ProposalCard> = {}) => {
      const card = proposal({ images: [image(1), image(2)], ...more });
      const [filter, report] = card.sessions;
      if (!filter || !report) throw new Error("No sessions");
      return {
        ...card,
        sessions: [
          { ...filter, images: [1, 2] },
          { ...report, images: [2] },
        ],
      };
    };
    const rows = () => screen.getAllByRole("listitem").map((li) => li.textContent?.match(/Gets image \d/g) ?? []);
    const leave = (image: number, session: RegExp) =>
      button(new RegExp(`^Leave out image ${image} for ${session.source}`));

    it("shows each under the session that gets it, and starts with all of them", () => {
      const { answer } = chat(pictured());
      expect(rows()).toEqual([["Gets image 1", "Gets image 2"], ["Gets image 2"]]);
      const shown = [...document.querySelectorAll("img")].map((img) => img.getAttribute("src"));
      expect(shown).toEqual(["p1", "p2", "p2"].map((data) => `data:image/png;base64,${data}`));
      press(enter);
      expect(answer.mock.calls[0]?.[1]).toEqual({ start: ["Fix the date filter.", "Add a PDF export."] });
    });

    it("leaves one out of its session alone, also once you edited a brief, wherever the card is shown", () => {
      const card = pictured();
      const { answer } = chat(card);
      fireEvent.click(leave(2, /#4211/));
      press({ key: "e" });
      fireEvent.change(screen.getByLabelText("#4211 Date filter"), { target: { value: "Move the menu." } });
      press({ key: "Escape" }, screen.getByLabelText("#4211 Date filter"));
      expect(rows()).toEqual([["Gets image 1"], ["Gets image 2"]]);
      cleanup();
      chat(card);
      expect(rows()).toEqual([["Gets image 1"], ["Gets image 2"]]);
      cleanup();
      const again = chat(card);
      press(enter);
      expect(answer).not.toHaveBeenCalled();
      expect(again.answer.mock.calls[0]?.[1]).toEqual({
        start: ["Move the menu.", "Add a PDF export."],
        leftOut: [[2], []],
      });
    });

    it("goes from one to the next with P, says so on the × it goes to and ↵ on its own, and keeps the focus there", () => {
      chat(pictured());
      const chips = () => screen.getAllByRole("button", { name: /^Leave out/ }).map((b) => b.textContent);
      expect(chips()).toEqual(["×P", "×", "×"]);
      press({ key: "p" });
      expect(document.activeElement).toBe(leave(1, /#4211/));
      expect(chips()).toEqual(["×↵", "×P", "×"]);
      press({ key: "p" });
      press({ key: "p" });
      expect(chips()).toEqual(["×P", "×", "×↵"]);
      fireEvent.click(leave(2, /#4215/));
      expect(document.activeElement).toBe(leave(2, /#4211/));
      fireEvent.click(leave(2, /#4211/));
      fireEvent.click(leave(1, /#4211/));
      expect(rows()).toEqual([[], []]);
      expect(document.activeElement).toBe(screen.getByRole("list", { name: "Proposed sessions" }));
    });

    it("goes to the next with the key you gave that in Settings, and shows it", () => {
      bindKeys({ "briefs.picture": "X" });
      chat(pictured());
      press({ key: "p" });
      expect(document.activeElement).toBe(document.body);
      expect(leave(1, /#4211/).textContent).toBe("×X");
      press({ key: "x" });
      expect(document.activeElement).toBe(leave(1, /#4211/));
    });

    it("keeps them as they are once it starts or is held in Needs you, and has no key in a session that isn't shown", () => {
      const card = pictured();
      const { again } = chat(card);
      again({ ...card, starting: true });
      expect(leave(1, /#4211/).disabled).toBe(true);
      expect(leave(1, /#4211/).textContent).toBe("×");
      cleanup();
      chat(card, true, true);
      expect(leave(1, /#4211/).disabled).toBe(true);
      cleanup();
      chat(card, false);
      expect(leave(1, /#4211/).textContent).toBe("×");
      press({ key: "p" });
      expect(document.activeElement).toBe(document.body);
    });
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
