// @vitest-environment jsdom
import { type ChecklistItem, type Noted, STEERED_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChatLog } from "../../../src/renderer/chat/ChatLog.js";
import { Finding } from "../../../src/renderer/find/unfold.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const said = (id: string, role: "user" | "assistant", content: string): UIMessage => ({
  ...{ id, role },
  parts: [{ type: "text", content }],
});
const chat = [
  said("u1", "user", "Fix the total"),
  said("a1", "assistant", "Fixed."),
  said("u2", "user", "And the refunds"),
  said("a2", "assistant", "On it."),
];
/** So many done, then the one under way if there is one, then the rest. */
const list = (all: number, done: number, doing = true): ChecklistItem[] =>
  Array.from({ length: all }, (_, i) => ({
    text: `Item ${i + 1}`,
    status: i < done ? "done" : i === done && doing ? "doing" : "waiting",
  }));
const under = (message: string, items?: ChecklistItem[], ...choices: string[]): Noted => ({
  ...{ message, ...(items && { items }) },
  choices: choices.map((choice) => ({ choice, over: "the other way", why: "it is simpler" })),
});

function log(checklist: Noted[], { busy = false, messages = chat, finding = false } = {}) {
  const view = (now: Noted[], busyNow: boolean) => (
    <Finding.Provider value={finding}>
      <ChatLog
        {...{ messages, busy: busyNow, working: busyNow, sent: 0, waiting: null, cards: null, checklist: now }}
        {...{ onStop: () => undefined, onMissed: () => undefined, onRewind: undefined }}
      />
    </Finding.Provider>
  );
  const { rerender } = render(view(checklist, busy));
  return (now: Noted[], busyNow: boolean) => rerender(view(now, busyNow));
}
/** What the turn of your message `id` shows: each group's head, then its rows and buttons. */
const shown = (id: string) =>
  [...document.querySelectorAll(`[data-turn="${id}"] .kd-noted .kd-receipt-group`)].map((g) =>
    [...g.querySelectorAll("h4, li, button")].map((el) => el.textContent),
  );
const openOlder = () => {
  for (const row of document.querySelectorAll(".kd-fold")) fireEvent.click(row);
};
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("a turn's checklist", () => {
  it("says what is done, under way and left, over the receipt, and follows the work", () => {
    const again = log([under("u2", list(3, 1), "Refunds round once too")], { busy: true });
    expect(shown("u2")).toEqual([
      ["Checklist1 of 3", "Done: Item 1", "Under way: Item 2", "Item 3"],
      ["Choices Claude made1", "Refunds round once tooInstead of the other way: it is simpler"],
    ]);
    again([under("u2", list(3, 2), "Refunds round once too")], true);
    expect(shown("u2")[0]).toEqual(["Checklist2 of 3", "Done: Item 1", "Done: Item 2", "Under way: Item 3"]);
  });

  it("has nothing under way when the turn is over, also when its process went without a word", () => {
    const again = log([under("u2", list(2, 0))], { busy: true });
    expect(shown("u2")[0]).toContain("Under way: Item 1");
    again([under("u2", list(2, 0))], false);
    expect(shown("u2")).toEqual([["Checklist0 of 2", "Item 1", "Item 2"]]);
  });

  it("folds once all of it is done and the turn is over", () => {
    const again = log([under("u2", list(3, 3))], { busy: true });
    expect(shown("u2")[0]).toHaveLength(4);
    again([under("u2", list(3, 3))], false);
    expect(shown("u2")).toEqual([["Checklist3 done", "Show all 3"]]);
    press("Show all 3");
    expect(shown("u2")).toEqual([["Checklist3 done", "Done: Item 1", "Done: Item 2", "Done: Item 3", "Fold the list"]]);
    press("Fold the list");
    expect(shown("u2")).toEqual([["Checklist3 done", "Show all 3"]]);
  });

  it("shows a long one from where the work is, as far as what is under way", () => {
    const again = log([under("u2", list(19, 11))], { busy: true });
    const rest = ["Item 13", "Item 14", "Item 15", "Item 16", "3 more"];
    expect(shown("u2")).toEqual([["Checklist11 of 19", "11 done", "Under way: Item 12", ...rest]]);
    press("11 done");
    expect(shown("u2")[0]).toHaveLength(1 + 19 + 1);
    expect(document.activeElement?.textContent).toBe("Fold the list");
    press("Fold the list");
    expect(document.activeElement?.textContent).toBe("11 done");
    const skipping = list(12, 1, false).map((i, at) => (at === 9 ? { ...i, status: "doing" as const } : i));
    again([under("u2", skipping)], true);
    expect(shown("u2")[0]?.slice(-2)).toEqual(["Under way: Item 10", "2 more"]);
    again([under("u2", list(12, 12))], true);
    expect(shown("u2")).toEqual([["Checklist12 done", "Show all 12"]]);
  });

  it("stands in the turn Claude last changed it in, and in an older one only where all of it was done", () => {
    const again = log([under("u1", list(2, 1, false), "Round once"), under("u2", list(3, 0))], { busy: true });
    openOlder();
    expect(shown("u1").map(([head]) => head)).toEqual(["Choices Claude made1"]);
    expect(shown("u2").map(([head]) => head)).toEqual(["Checklist0 of 3"]);
    again([under("u1", list(2, 2)), under("u2", list(3, 0))], true);
    expect(shown("u1")).toEqual([["Checklist2 done", "Show all 2"]]);
    again([under("u1", list(2, 1, false)), under("u2", undefined, "Keep the old ones")], true);
    expect(shown("u1").map(([head]) => head)).toEqual(["Checklist1 of 2"]);
    expect(shown("u2").map(([head]) => head)).toEqual(["Choices Claude made1"]);
  });

  it("puts what came after a message you sent into the turn in that turn", () => {
    const steered = { ...said("u3", "user", "Also the email"), metadata: { [STEERED_FLAG]: true } };
    log([under("u2", list(2, 0), "One"), under("u3", list(3, 1), "Two")], { messages: [...chat, steered], busy: true });
    expect(shown("u2").map(([head]) => head)).toEqual(["Checklist1 of 3", "Choices Claude made2"]);
  });

  it("stands in the first turn when its message is no longer in the chat", () => {
    log([under("gone", list(2, 1, false), "Round once")], { messages: chat.slice(2) });
    expect(shown("u2").map(([head]) => head)).toEqual(["Checklist1 of 2", "Choices Claude made1"]);
  });

  it("shows nothing where Claude made no list and no choice, or emptied its list", () => {
    log([under("u2", [])]);
    expect(document.querySelector(".kd-noted")).toBeNull();
  });

  it("is found in where it is folded", () => {
    log([under("u2", list(19, 11))], { busy: true, finding: true });
    const unseen = [...document.querySelectorAll(".kd-noted [hidden] li")].map((li) => li.textContent);
    expect(unseen).toHaveLength(11 + 3);
    expect(unseen[0]).toBe("Done: Item 1");
  });
});
