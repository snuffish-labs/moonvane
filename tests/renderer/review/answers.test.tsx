// @vitest-environment jsdom
// Claude's answers to your comments in a session's Review (plan RV4).

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SentComment } from "../../../src/renderer/review/comments.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Line 2 was "old", and is "new" now. */
const FILE: FileDiff = {
  ...{ path: "src/a.ts", status: "modified", binary: false, added: 1, removed: 1, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, section: "" },
      lines: [
        { kind: "context", text: "first", old: 1, new: 1 },
        { kind: "del", text: "old", old: 2 },
        { kind: "add", text: "new", new: 2 },
        { kind: "context", text: "last", old: 3, new: 3 },
      ],
    },
  ],
};
const on = (n: number, line: number, before: string, text: string): SentComment => ({
  ...{ n, path: "src/a.ts", line, removed: false, before: [before], text },
});
const RENAME: SentComment = {
  ...on(1, 2, "old", "Call it new."),
  answer: { state: "fixed", text: "It is new now.", changed: [{ path: "src/a.ts", line: 2 }] },
};
const DROP: SentComment = {
  ...on(2, 3, "last", "Drop this line."),
  answer: { state: "disagrees", text: "The page needs it.", changed: [{ path: "src/page.ts", line: 9 }] },
};
const ELSEWHERE: SentComment = {
  ...on(3, 7, "charge(order);", "Can this fail?"),
  path: "src/pay.ts",
  answer: { state: "not-fixed", text: "It can, and nothing catches it.", changed: [] },
};
const WAITS = on(4, 1, "first", "Add a test.");

/** The same functions at each draw, as the bridge's are: another one reads the changes again. */
const READS = { diff: async () => [FILE], newer: async () => 0, lines: async () => ["first", "new", "last"] };

/** No file but the changed ones is there. */
const KEPT = { settle: async () => undefined, blobs: async (_id: string, paths: string[]) => paths.map(() => null) };

type Props = Partial<ComponentProps<typeof ReviewView>>;
function view(sent: SentComment[], more: Props = {}) {
  const settle = vi.fn(async (_id: string, _n: number) => undefined);
  const spies = { settle, send: vi.fn(), reviewed: vi.fn(async () => undefined), open: vi.fn(async () => undefined) };
  const drawn = (now: SentComment[], props: Props = {}) => (
    <ReviewView
      sessionId="1"
      link="l1"
      {...READS}
      revert={async () => undefined}
      onChat={() => undefined}
      mac
      {...{ send: spies.send, reviewed: spies.reviewed, open: spies.open, kept: { ...KEPT, sent: now, settle } }}
      {...more}
      {...props}
    />
  );
  const { rerender } = render(drawn(sent));
  return { ...spies, now: (next: SentComment[], props?: Props) => rerender(drawn(next, props)) };
}

const list = () => screen.findByRole("navigation", { name: "Claude's answers" });
const groups = async () =>
  within(await list())
    .getAllByRole("heading")
    .map((h) => h.textContent);
const row = async (text: string) => within(await list()).findByRole("button", { name: new RegExp(`^${text}`) });
/** The open answer, once it is there. */
const card = (path = "src/a.ts") => screen.findByRole("article", { name: `Your comment on ${path}` });
const noCard = () => expect(screen.queryByRole("article", { name: /^Your comment on/ })).toBeNull();
/** The line it stands under. */
const lineOver = (el: HTMLElement) => el.closest("[data-hunk], .kd-review-hunk") && el.parentElement?.parentElement;
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

/** Presses Reply on the open answer and writes in its box. */
const writeReply = async (path: string, text: string) => {
  fireEvent.click(within(await card(path)).getByRole("button", { name: "Reply" }));
  writeIn(await screen.findByRole("textbox", { name: new RegExp(`^Comment on ${path}`) }), text);
};
const written = () => screen.getByRole("textbox", { name: /^Comment on/ }).textContent;

describe("Claude's answers in Review", () => {
  it("lists the comments by what Claude answered, with what needs you most first", async () => {
    view([RENAME, DROP, ELSEWHERE, WAITS]);
    expect(await groups()).toEqual(["Disagrees1", "Not fixed1", "No answer yet1", "Fixed1"]);
    expect(within(await list()).getByText("0 of 4 settled")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Files 1" }));
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Answers 4" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows the files until Claude has answered, and for a session without comments nothing else", async () => {
    const { now } = view([WAITS], { shown: true });
    expect(await screen.findByRole("navigation", { name: "Changed files" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Answers 1" })).toBeTruthy();
    // An answer that comes while you read the files leaves the list alone; you find it when you come back.
    now([{ ...WAITS, answer: RENAME.answer as never }], { shown: true });
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
    now([{ ...WAITS, answer: RENAME.answer as never }], { shown: false });
    now([{ ...WAITS, answer: RENAME.answer as never }], { shown: true });
    expect(await list()).toBeTruthy();
    now([], { shown: true });
    expect(screen.queryByRole("button", { name: /^Answers/ })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
  });

  it("opens the one you pick under its line, where Claude took that out too", async () => {
    view([RENAME, DROP]);
    fireEvent.click(await row("Call it new"));
    const fixed = await card();
    expect(fixed.textContent).toContain("It is new now.");
    expect(within(fixed).getByText("removed line 2")).toBeTruthy();
    expect(lineOver(fixed)?.textContent).toContain("old");
    fireEvent.click(await row("Drop this line"));
    await waitFor(async () => expect((await card()).textContent).toContain("The page needs it."));
    expect(within(await card()).getByText("line 3")).toBeTruthy();
  });

  it("ends with the whole card in sight, once its line is", async () => {
    const seen: Element[] = [];
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    view([RENAME, DROP]);
    fireEvent.click(await row("Drop this line"));
    expect(seen.at(-1)).toBe(await card());
    Element.prototype.scrollIntoView = was;
  });

  it("goes over the files with one whose file isn't in the changes, with the code it was on", async () => {
    view([ELSEWHERE]);
    fireEvent.click(await row("Can this fail"));
    const it = await card("src/pay.ts");
    expect(within(it).getByText("src/pay.ts:7 · not in these changes")).toBeTruthy();
    expect(within(it).getByText("charge(order);")).toBeTruthy();
    expect(document.activeElement).toBe(it);
  });

  describe("on a file Claude left as it was", () => {
    const PAY = Array.from({ length: 30 }, (_, i) => (i === 6 ? "charge(order);" : `pay ${i + 1}`));
    const ANSWERED: SentComment = {
      ...on(5, 20, "pay 20", "Is this rounded?"),
      path: "src/pay.ts",
      answer: { state: "answered", text: "Yes, to the cent.", changed: [] },
    };
    /** `src/pay.ts` is there and didn't change. */
    const there = (sent: SentComment[], more: Props = {}) => {
      const settle = vi.fn(async (_id: string, _n: number) => undefined);
      const blobs = async (_id: string, paths: string[]) => paths.map((path) => (path === "src/pay.ts" ? "p1" : null));
      const lines = async (_id: string, blob: string) => (blob === "p1" ? PAY : ["first", "new", "last"]);
      const kept = (now: SentComment[]) => ({ kept: { sent: now, settle, blobs } });
      const { now, ...spies } = view(sent, { lines, ...kept(sent), ...more });
      return { ...spies, settle, now: (next: SentComment[], props?: Props) => now(next, { ...kept(next), ...props }) };
    };
    const pay = () => screen.findByRole("article", { name: "src/pay.ts" });
    const noPay = () => waitFor(() => expect(screen.queryByRole("article", { name: "src/pay.ts" })).toBeNull());
    const linesIn = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLElement>(".kd-review-row")].map((r) => Number(r.dataset.line));

    it("shows the file among the changes with the answer under its line, and doesn't count it", async () => {
      there([ELSEWHERE, ANSWERED]);
      const file = await pay();
      expect(within(file).getByText("unchanged since your review")).toBeTruthy();
      expect(within(file).getByText("lines 4–10")).toBeTruthy();
      expect(linesIn(file)).toEqual([4, 5, 6, 7, 8, 9, 10, 17, 18, 19, 20, 21, 22, 23]);
      expect(within(file).queryByRole("checkbox")).toBeNull();
      expect(within(file).queryByRole("button", { name: /Revert/ })).toBeNull();
      expect(within(file).queryByText(/hunk 1/)).toBeNull();
      expect(screen.getByRole("button", { name: "Files 1" })).toBeTruthy();
      fireEvent.click(await row("Can this fail"));
      const it = await card("src/pay.ts");
      expect(file.contains(it)).toBe(true);
      expect(lineOver(it)?.textContent).toContain("charge(order);");
      expect(within(it).getByText("line 7")).toBeTruthy();
    });

    it("says since when in each scope", async () => {
      there([ELSEWHERE]);
      await pay();
      fireEvent.click(screen.getByRole("button", { name: "Not committed" }));
      expect(await screen.findByText("unchanged since the last commit")).toBeTruthy();
    });

    it("shows it until its answers are settled, and again for one you open", async () => {
      const { now } = there([RENAME, ELSEWHERE]);
      await pay();
      now([RENAME, { ...ELSEWHERE, settled: true }]);
      await noPay();
      fireEvent.click(await row("Can this fail"));
      expect((await pay()).contains(await card("src/pay.ts"))).toBe(true);
      expect(document.activeElement?.textContent).toContain("charge(order);");
      fireEvent.click(await row("Call it new"));
      await noPay();
    });

    it("keeps it for a reply you are writing, and for its draft", async () => {
      const { now, send } = there([RENAME, ELSEWHERE]);
      fireEvent.click(await row("Can this fail"));
      await writeReply("src/pay.ts", "Catch it.");
      now([RENAME, { ...ELSEWHERE, settled: true }]);
      fireEvent.click(await row("Call it new"));
      expect(written()).toBe("Catch it.");
      fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
      expect(within(await pay()).getByText("Catch it.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /^Request changes · 1/ }));
      expect(send.mock.calls[0]?.[0]).toContain("`src/pay.ts:7` (on your answer to comment 3)");
      await noPay();
    });

    it("has nothing for V to mark there, and gives Approve nothing to approve", async () => {
      there([ELSEWHERE], { diff: async () => [] });
      (await pay()).focus();
      press("v");
      expect((screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(true);
      expect(localStorage.length).toBe(0);
    });

    it("doesn't count it among the files to view in a narrow window", async () => {
      vi.stubGlobal("matchMedia", windowOf(true));
      there([ELSEWHERE]);
      await pay();
      expect(screen.getByText("0 of 1 files viewed")).toBeTruthy();
    });

    it("stands still while files change, though it shows nothing else", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const diff = vi.fn(async () => []);
        there([ELSEWHERE], { diff, newer: async () => 1 });
        fireEvent.click(await row("Can this fail"));
        await writeReply("src/pay.ts", "Catch it.");
        await vi.advanceTimersByTimeAsync(6_000);
        expect(await screen.findByText(/^1 file has changed/)).toBeTruthy();
        expect(diff).toHaveBeenCalledTimes(1);
        expect(written()).toBe("Catch it.");
      } finally {
        vi.useRealTimers();
      }
    });

    it("stays in Since they parted while you write in it", async () => {
      const clashes = [{ id: "2", name: "2", file: "a.ts", path: "a.ts", more: 0, parted: "a1" }];
      const { now } = there([ELSEWHERE], { clashes });
      fireEvent.click(await screen.findByRole("button", { name: "Since they parted" }));
      await screen.findByText("unchanged since they parted");
      fireEvent.click(await row("Can this fail"));
      await writeReply("src/pay.ts", "Catch it.");
      now([ELSEWHERE], { clashes: [] });
      expect(written()).toBe("Catch it.");
      expect(screen.getByText("unchanged since they parted")).toBeTruthy();
    });

    it("moves a draft along when its lines stand elsewhere, as after a pull from main", async () => {
      let main: string[] = [];
      const blobs = async (_id: string, paths: string[]) =>
        paths.map((p) => (p === "src/pay.ts" ? `p${main.length}` : null));
      const lines = async (_id: string, blob: string) =>
        blob.startsWith("p") ? [...main, ...PAY] : ["first", "new", "last"];
      const kept = { sent: [ELSEWHERE], settle: async () => undefined, blobs };
      const { send, now } = view([ELSEWHERE], { lines, kept, shown: true });
      fireEvent.click(await row("Can this fail"));
      await writeReply("src/pay.ts", "Catch it.");
      fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
      main = ["from", "main"];
      now([ELSEWHERE], { shown: false });
      now([ELSEWHERE], { shown: true });
      await waitFor(async () => expect(within(await pay()).getByText("lines 6–12")).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: /^Request changes · 1/ }));
      expect(send.mock.calls[0]?.[0]).toContain("`src/pay.ts:9`");
    });

    it("is found again by the place of a question about it in the chat", async () => {
      const askBox: Props["askBox"] = ({ at }) => <p className="kd-ask-under">About line {at.line}</p>;
      const ask = { asked: { path: "src/pay.ts", line: 7, removed: false }, code: "charge(order);" };
      const settled: SentComment = { ...ELSEWHERE, settled: true };
      there([settled], { askBox, ask, diff: async () => [FILE] });
      expect((await pay()).contains(await screen.findByText("About line 7"))).toBe(true);
      expect(screen.getByRole("button", { name: "Since my review" }).getAttribute("aria-pressed")).toBe("true");
    });

    it("stands over the files when its line isn't there any more, or the file can't be read", async () => {
      there([{ ...ELSEWHERE, before: ["gone();"] }]);
      fireEvent.click(await row("Can this fail"));
      expect((await card("src/pay.ts")).textContent).toContain("not in these changes");
      cleanup();
      const lines = async () => Promise.reject(new Error("no such blob"));
      there([ELSEWHERE], { lines, diff: async () => [] });
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Couldn't read the files Claude left as they were: no such blob",
      );
      fireEvent.click(await row("Can this fail"));
      expect((await card("src/pay.ts")).textContent).toContain("not in these changes");
    });
  });

  it("gives a question Claude answered a group of its own, and Done", async () => {
    const asked: SentComment = { ...DROP, answer: { state: "answered", text: "Yes, the page does.", changed: [] } };
    view([RENAME, asked, ELSEWHERE, WAITS]);
    expect(await groups()).toEqual(["Not fixed1", "Answered1", "No answer yet1", "Fixed1"]);
    fireEvent.click(await row("Drop this line"));
    expect(within(await card()).getByText("Answered")).toBeTruthy();
    expect(within(await card()).getByRole("button", { name: /^Done/ })).toBeTruthy();
  });

  it("shows them also when Claude changed nothing", async () => {
    view([ELSEWHERE], { diff: async () => [] });
    expect(await row("Can this fail")).toBeTruthy();
    expect(screen.getByText(/No changes in this scope/)).toBeTruthy();
  });

  it("goes with N from answer to answer, and past one it waits for", async () => {
    view([RENAME, DROP, WAITS]);
    fireEvent.click(await row("Drop this line"));
    await card();
    press("n");
    await waitFor(async () => expect((await card()).textContent).toContain("Call it new."));
    press("n");
    await waitFor(async () => expect((await card()).textContent).toContain("Drop this line."));
  });

  it("settles the open one with X and goes to the next, and with none left puts it away", async () => {
    const { settle, now } = view([RENAME, DROP]);
    fireEvent.click(await row("Drop this line"));
    await card();
    press("x");
    expect(settle).toHaveBeenCalledExactlyOnceWith("1", 2);
    await waitFor(async () => expect((await card()).textContent).toContain("Call it new."));
    now([RENAME, { ...DROP, settled: true }]);
    expect(within(await list()).getByText("1 of 2 settled")).toBeTruthy();
    fireEvent.click(within(await card()).getByRole("button", { name: /^Done/ }));
    expect(settle).toHaveBeenLastCalledWith("1", 1);
    noCard();
    // The review's keys go on working.
    expect(document.activeElement?.closest(".kd-review")).toBeTruthy();
  });

  it("says when one couldn't be settled", async () => {
    const settle = async () => Promise.reject(new Error("the session is gone"));
    view([RENAME], { kept: { ...KEPT, sent: [RENAME], settle } });
    fireEvent.click(await row("Call it new"));
    fireEvent.click(within(await card()).getByRole("button", { name: /^Done/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't settle the comment: the session is gone");
  });

  it.each([
    ["under its line", DROP, "src/a.ts", "`src/a.ts:3` (on your answer to comment 2), on `last`: Still."],
    [
      "over the files",
      ELSEWHERE,
      "src/pay.ts",
      "`src/pay.ts:7` (on your answer to comment 3), on `charge(order);`: Still.",
    ],
  ])("drafts a reply %s, which goes with your next review", async (_, comment, path, said) => {
    const { send, reviewed } = view([comment]);
    fireEvent.click(await row(comment.text.slice(0, 8)));
    fireEvent.click(within(await card(path)).getByRole("button", { name: "Reply" }));
    writeIn(await screen.findByRole("textbox", { name: new RegExp(`^Comment on ${path}`) }), "Still.");
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    expect(within(await list()).getByText("Reply drafted")).toBeTruthy();
    expect(screen.getByText("Still.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Request changes · 1/ }));
    expect(send.mock.calls[0]?.[0]).toContain(`${comment.n + 1}. ${said}`);
    expect(reviewed).toHaveBeenCalledWith("1", [expect.objectContaining({ n: comment.n + 1, replyTo: comment.n })]);
  });

  it("goes by the keys you chose for the next answer and for settling", async () => {
    bindKeys({ "review.nextAnswer": "U", "review.settle": "I" });
    const { settle } = view([RENAME, DROP]);
    fireEvent.click(await row("Call it new"));
    press("n");
    press("x");
    expect(settle).not.toHaveBeenCalled();
    press("u");
    await waitFor(async () => expect((await card()).textContent).toContain("Drop this line."));
    expect(within(await card()).getByRole("button", { name: /I$/ })).toBeTruthy();
    press("i");
    expect(settle).toHaveBeenCalledExactlyOnceWith("1", 2);
  });

  it("goes back to a reply you are writing over the files, rather than on without it", async () => {
    const { settle } = view([DROP, ELSEWHERE]);
    fireEvent.click(await row("Can this fail"));
    await writeReply("src/pay.ts", "Catch it.");
    fireEvent.click(await row("Drop this line"));
    expect(written()).toBe("Catch it.");
    fireEvent.click(within(await card("src/pay.ts")).getByRole("button", { name: /^Leave it/ }));
    expect(written()).toBe("Catch it.");
    expect(settle).not.toHaveBeenCalled();
    // Without text there is nothing to go back to.
    writeIn(screen.getByRole("textbox", { name: /^Comment on/ }), "");
    fireEvent.click(await row("Drop this line"));
    await card();
    expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
  });

  it("keeps a reply the one to its own comment when you press Reply on another", async () => {
    const { send } = view([RENAME, DROP]);
    fireEvent.click(await row("Call it new"));
    await writeReply("src/a.ts", "Newer.");
    fireEvent.click(await row("Drop this line"));
    await waitFor(async () => expect((await card()).textContent).toContain("Drop this line."));
    fireEvent.click(within(await card()).getByRole("button", { name: "Reply" }));
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Request changes · 1/ }));
    expect(send.mock.calls[0]?.[0]).toContain("(on your answer to comment 1)");
  });

  it("tells main of each change to the drafts, whose words else reach the disk seconds later", async () => {
    const onDrafts = vi.fn();
    view([RENAME], { onDrafts });
    fireEvent.click(await row("Call it new"));
    await writeReply("src/a.ts", "Newer.");
    expect(onDrafts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    expect(onDrafts).toHaveBeenCalledOnce();
  });

  it("puts the open answer away as you approve", async () => {
    view([RENAME]);
    fireEvent.click(await row("Call it new"));
    await card();
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    noCard();
  });

  it("names a comment in its row without Markdown signs", async () => {
    view([{ ...RENAME, text: "Make this **clearer**, in `a.ts`." }]);
    expect(await row("Make this clearer, in a.ts")).toBeTruthy();
    writeIn(screen.getByRole("searchbox", { name: "Filter comments" }), "this clearer");
    expect(await row("Make this clearer, in a.ts")).toBeTruthy();
  });

  it("says that a suggestion takes lines out, which has no words of its own", async () => {
    view([{ ...RENAME, text: "```suggestion\n```" }]);
    expect(await row("Take these lines out")).toBeTruthy();
  });

  it("shows a reply with its comment also in a scope without its line", async () => {
    const elsewhere = { ...FILE, path: "src/b.ts" };
    const diff = async (_id: string, scope: unknown) => [scope === "session" ? elsewhere : FILE];
    // It was written where the lines stand now, not where they were.
    const moved = { ...DROP, line: 12 };
    view([moved], { diff });
    fireEvent.click(await row("Drop this line"));
    await writeReply("src/a.ts", "Do drop it.");
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: "Whole session" }));
    await screen.findByRole("article", { name: "src/b.ts" });
    expect(await screen.findByText(/not in these changes/)).toBeTruthy();
    expect(screen.getByText("Do drop it.")).toBeTruthy();
  });

  it("keeps the review's keys working after the switch between Files and Answers", async () => {
    view([RENAME]);
    fireEvent.click(await row("Call it new"));
    const files = screen.getByRole("button", { name: "Files 1" });
    files.focus();
    fireEvent.click(files);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Files 1" }));
    press("x");
    noCard();
  });

  it("goes to a place Claude names, or opens its file when that isn't in the changes", async () => {
    const { open } = view([RENAME, DROP]);
    fireEvent.click(await row("Drop this line"));
    fireEvent.click(within(await card()).getByRole("button", { name: "page.ts:9" }));
    expect(open).toHaveBeenCalledExactlyOnceWith("1", "src/page.ts", 9);
    fireEvent.click(await row("Call it new"));
    fireEvent.click(await within(await card()).findByRole("button", { name: "a.ts:2" }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("finds a comment by its words, Claude's or its file", async () => {
    view([RENAME, DROP, ELSEWHERE]);
    const box = within(await list()).getByRole("searchbox", { name: "Filter comments" });
    for (const [text, found] of [
      ["page needs", "Drop this line."],
      ["pay.ts:7", "Can this fail?"],
    ] as const) {
      fireEvent.change(box, { target: { value: text } });
      expect(
        within(await list())
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual([expect.stringContaining(found)]);
    }
    fireEvent.change(box, { target: { value: "nothing here" } });
    expect(screen.getByText("No comment matches “nothing here”.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(within(await list()).getAllByRole("listitem")).toHaveLength(3);
  });

  it("settles or replies from a row's right-click menu", async () => {
    const { settle } = view([RENAME]);
    fireEvent.contextMenu(await row("Call it new"));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Done/ }));
    expect(settle).toHaveBeenCalledExactlyOnceWith("1", 1);
  });
});
