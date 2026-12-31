// @vitest-environment jsdom
// What review skills found in a session's own changes, in its Review (plan RV6b).

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SentComment } from "../../../src/renderer/review/comments.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import type { OwnFinding, OwnReview } from "../../../src/shared/findings.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { heldBy, writeIn } from "../../helpers/write-in.js";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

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
const finding = (title: string, line: number, before: string, more: Partial<OwnFinding> = {}): OwnFinding => ({
  ...{ path: "src/a.ts", line, title, severity: "should-fix", verified: true, ticked: true, before: [before] },
  ...{ happens: `${title} happens.`, proof: "Followed.", fix: "Do this.", text: `Fix: ${title}` },
  ...more,
});
const MINOR = finding("Name says little", 3, "last", { severity: "minor", ticked: false, verified: false });
const BLOCKS = finding("New breaks old", 2, "new", { severity: "blocking" });
const OFF = finding("Pay can fail", 7, "charge(order);", { path: "src/pay.ts" });
const by = (skill: string, ...findings: OwnFinding[]): OwnReview => ({ by: skill, at: 1, from: 1, findings });

const READS = {
  diff: async () => [FILE],
  newer: async () => 0,
  lines: async (_id: string, blob: string) => (blob === "b1" ? ["first", "new", "last"] : ["charge(order);"]),
};
const KEPT = { settle: async () => undefined, blobs: async (_id: string, paths: string[]) => paths.map(() => null) };

type Props = Partial<ComponentProps<typeof ReviewView>>;
function view(reviews: OwnReview[], more: Props = {}) {
  const spies = {
    send: vi.fn(),
    reviewed: vi.fn(async (_id: string, _comments: SentComment[]) => undefined),
    tick: vi.fn(async (..._args: unknown[]) => undefined),
    over: vi.fn(async (_id: string, _by: string) => undefined),
  };
  const { tick, over } = spies;
  const drawn = (now: OwnReview[], props: Props = {}) => (
    <ReviewView
      sessionId="1"
      link="l1"
      {...READS}
      revert={async () => undefined}
      open={async () => undefined}
      onChat={() => undefined}
      mac
      kept={{ ...KEPT, sent: undefined }}
      {...{ send: spies.send, reviewed: spies.reviewed, own: { reviews: now, tick, over } }}
      {...more}
      {...props}
    />
  );
  const { rerender } = render(drawn(reviews));
  return { ...spies, now: (next: OwnReview[], props?: Props) => rerender(drawn(next, props)) };
}

const list = () => screen.findByRole("navigation", { name: "What a review skill found" });
const row = async (title: string) => within(await list()).findByRole("button", { name: new RegExp(`^${title}`) });
const card = (title: string) => screen.findByRole("region", { name: new RegExp(`^Finding on line \\d+: ${title}`) });
const isOpen = async (title: string) => within(await card(title)).queryByText("What happens") !== null;
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const pick = async (title: string) => {
  // Known once the changes are read.
  await card(title);
  fireEvent.click(await row(title));
};

describe("a review skill's findings in a session's Review", () => {
  it("lists them by how serious they are, with what Claude is to fix ticked", async () => {
    const { tick } = view([by("team-review", MINOR, BLOCKS), by("a11y", OFF)]);
    const heads = within(await list()).getAllByRole("heading");
    expect(heads.map((h) => h.textContent)).toEqual(["Blocking1", "Should fix1", "Minor1"]);
    expect(within(await list()).getByText("2 to fix")).toBeTruthy();
    const minor = screen.getByRole<HTMLInputElement>("checkbox", { name: "Have Claude fix: Name says little" });
    expect(minor.checked).toBe(false);
    fireEvent.click(minor);
    expect(tick).toHaveBeenCalledWith("1", "team-review", 0, true, undefined);
    fireEvent.click(screen.getByRole("button", { name: "Files 1" }));
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
  });

  it("opens the one you pick under its line, and leaves the others folded", async () => {
    view([by("team-review", BLOCKS, MINOR)]);
    await pick("New breaks old");
    expect(await isOpen("New breaks old")).toBe(true);
    expect((await card("New breaks old")).textContent).toContain("team-review");
    expect(await isOpen("Name says little")).toBe(false);
  });

  it("answers the open one with a key and goes to the next", async () => {
    const { tick } = view([by("team-review", BLOCKS, OFF, MINOR)]);
    await pick("New breaks old");
    press("x");
    expect(tick).toHaveBeenLastCalledWith("1", "team-review", 0, false, undefined);
    expect((await row("Pay can fail")).getAttribute("aria-current")).toBe("true");
    press("n");
    expect(await isOpen("Name says little")).toBe(true);
    press("a");
    expect(tick).toHaveBeenLastCalledWith("1", "team-review", 2, true, undefined);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("has a finding fixed with the key you picked", async () => {
    bindKeys({ "review.fix": "U" });
    const { tick } = view([by("team-review", MINOR)]);
    await pick("Name says little");
    expect((await card("Name says little")).textContent).toContain("Claude fixes itU");
    press("u");
    expect(tick).toHaveBeenCalledExactlyOnceWith("1", "team-review", 0, true, undefined);
  });

  it("keeps what you change Claude's words to, and ticks it", async () => {
    const { tick } = view([by("team-review", MINOR)]);
    await pick("Name says little");
    press("e");
    writeIn(await screen.findByRole("textbox", { name: "What Claude is told of: Name says little" }), "Call it page.");
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(tick).toHaveBeenCalledWith("1", "team-review", 0, true, "Call it page.");
    expect(screen.queryByRole("textbox", { name: /^What Claude is told/ })).toBeNull();
  });

  it("doesn't drop words you are changing for another finding, or for the review", async () => {
    const { send, over } = view([by("team-review", MINOR, BLOCKS)]);
    await pick("Name says little");
    press("e");
    const box = await screen.findByRole("textbox", { name: "What Claude is told of: Name says little" });
    const field = writeIn(box, "Call it page.");
    fireEvent.contextMenu(await row("New breaks old"));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Edit/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(field.isConnected).toBe(true);
    expect(heldBy(field)).toBe("Call it page.");
    expect(document.activeElement).toBe(field);
    expect(send).not.toHaveBeenCalled();
    expect(over).not.toHaveBeenCalled();
  });

  it("keeps the open one open when another skill's findings go away", async () => {
    const [first, second] = [by("a11y", OFF, BLOCKS), by("team-review", MINOR)];
    const { now } = view([first, second]);
    await pick("Name says little");
    now([second]);
    expect((await row("Name says little")).getAttribute("aria-current")).toBe("true");
  });

  it("leaves E to the code once the cursor is on another line", async () => {
    view([by("team-review", BLOCKS)], { edit: async () => undefined });
    await pick("New breaks old");
    const code = document.querySelector('.kd-review-row[data-line="1"] .kd-diff-code');
    if (!code?.firstChild) throw new Error("no first line");
    code.closest<HTMLElement>('[contenteditable="true"]')?.focus();
    window.getSelection()?.collapse(code.firstChild, 0);
    press("e");
    expect(screen.queryByRole("textbox", { name: /^What Claude is told/ })).toBeNull();
    expect(await screen.findByRole("textbox", { name: /of a\.ts$/ })).toBeTruthy();
  });

  it("acts on the card you are in, of several with no line here", async () => {
    const { tick } = view([by("team-review", OFF, { ...OFF, title: "Pay is slow" })]);
    await pick("Pay can fail");
    const second = await card("Pay is slow");
    expect(within(second).getByRole("button", { name: "Leave it" })).toBeTruthy();
    const box = within(second).getByRole("checkbox");
    act(() => box.focus());
    fireEvent.keyDown(box, { key: "x" });
    expect(tick).toHaveBeenCalledExactlyOnceWith("1", "team-review", 1, false, undefined);
  });

  it("sends the ticked ones with the review, and then none is left", async () => {
    const { send, reviewed, over } = view([by("team-review", BLOCKS, MINOR), by("a11y", OFF)]);
    await list();
    fireEvent.click(screen.getByRole("button", { name: /^Request changes · 2/ }));
    const said = send.mock.lastCall?.[0];
    expect(said).toContain("Fix: New breaks old");
    expect(said).toContain("Fix: Pay can fail");
    expect(said).not.toContain("Name says little");
    expect(reviewed.mock.lastCall?.[1].map((c) => [c.n, c.path, c.before])).toEqual([
      [1, "src/a.ts", ["new"]],
      [2, "src/pay.ts", ["charge(order);"]],
    ]);
    await waitFor(() =>
      expect(over.mock.calls).toEqual([
        ["1", "team-review"],
        ["1", "a11y"],
      ]),
    );
  });

  it("sends the ticked ones as notes with an approval too", async () => {
    const { send, reviewed, over } = view([by("team-review", BLOCKS, MINOR)]);
    await list();
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(send.mock.lastCall?.[0]).toContain("Fix: New breaks old");
    expect(reviewed).toHaveBeenCalledWith("1", []);
    await waitFor(() => expect(over).toHaveBeenCalledWith("1", "team-review"));
  });

  it("says where one is that has no line in the changes", async () => {
    view([by("team-review", OFF)]);
    const off = await screen.findByRole("region", { name: "Findings with no line here" });
    expect(off.textContent).toContain("src/pay.ts, line 7 · not in these changes");
  });

  it("shows a file that isn't among the changes, for the finding in it", async () => {
    view([by("team-review", { ...OFF, line: 1 })], {
      kept: { ...KEPT, sent: undefined, blobs: async (_id, paths) => paths.map(() => "b2") },
    });
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    expect(await within(file).findByRole("region", { name: /Pay can fail$/ })).toBeTruthy();
  });

  it("goes to the first one when the chat asks for the findings", async () => {
    const onAskShown = vi.fn();
    view([by("team-review", MINOR, BLOCKS)], { ask: "findings", onAskShown });
    await waitFor(async () => expect(await isOpen("New breaks old")).toBe(true));
    expect(onAskShown).toHaveBeenCalled();
  });

  it("says what went wrong when a tick can't be kept", async () => {
    const tick = async () => {
      throw new Error("The session is gone.");
    };
    view([], { own: { reviews: [by("team-review", MINOR)], tick, over: async () => undefined } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Have Claude fix: Name says little" }));
    expect(await screen.findByText("Couldn't keep what you picked: The session is gone.")).toBeTruthy();
  });

  it("stands beside Claude's answers, and gives way to them once the findings are sent", async () => {
    const answered: SentComment = {
      ...{ n: 1, path: "src/a.ts", line: 2, removed: false, before: ["new"], text: "Is it?" },
      answer: { state: "not-fixed", text: "It is.", changed: [] },
    };
    const { now } = view([by("team-review", MINOR)], { kept: { ...KEPT, sent: [answered] } });
    await list();
    expect(screen.getByRole("button", { name: "Answers 1" })).toBeTruthy();
    now([]);
    expect(screen.queryByRole("button", { name: /^Findings/ })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "What a review skill found" })).toBeNull();
  });
});

/** A second file, with one line added. */
const PAGE: FileDiff = {
  ...{ path: "src/page.ts", status: "added", binary: false, added: 1, removed: 0, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "" },
      lines: [{ kind: "add", text: "first", new: 1 }],
    },
  ],
};
const NO_TITLE = finding("Page has no title", 1, "first", { path: "src/page.ts" });

describe("a review skill's findings one at a time", () => {
  const three = [by("team-review", NO_TITLE, BLOCKS, OFF)];
  const start = async (reviews = three, more: Props = {}) => {
    const spies = { onChat: vi.fn(), onZen: vi.fn() };
    const shown = view(reviews, { diff: async () => [FILE, PAGE], ...spies, ...more });
    // Known once the changes are read.
    await screen.findAllByRole("region", { name: /^Finding on line/ });
    return { ...spies, ...shown };
  };
  const pressZen = () =>
    fireEvent.keyDown(screen.getByRole("region", { name: "Review changes" }), { key: "Z", shiftKey: true });
  const button = (name: RegExp) => screen.getByRole("button", { name });
  const filesShown = () =>
    [...document.querySelectorAll<HTMLElement>(".kd-review-file:not([hidden])")].map((f) => f.dataset.path);
  const alone = async (title: string) => {
    await screen.findByRole("img", { name: /^Finding \d of \d$/ });
    const region = await card(title);
    // The keys follow once you are there.
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(screen.getAllByRole("region", { name: /^Finding on line/ })).toEqual([region]);
    return region;
  };

  it("shows the change each is about alone, with your answer under it", async () => {
    const { tick, onZen, onChat } = await start();
    fireEvent.click(button(/^One at a time/));
    const first = await alone("New breaks old");
    expect(filesShown()).toEqual(["src/a.ts"]);
    expect(first.textContent).toContain("Next: Page has no title");
    expect(onZen).toHaveBeenLastCalledWith({ where: "finding 1 of 3", scope: "Since my review" });
    // Your cursor is on its line, so the keys go with it.
    await waitFor(() => expect(document.querySelector("[data-landed]")?.getAttribute("data-at")).toBe("2"));
    press("Enter");
    expect(tick).toHaveBeenLastCalledWith("1", "team-review", 1, true, undefined);
    await alone("Page has no title");
    expect(filesShown()).toEqual(["src/page.ts"]);
    press("x");
    expect(tick).toHaveBeenLastCalledWith("1", "team-review", 0, false, undefined);
    const last = await alone("Pay can fail");
    expect(filesShown()).toEqual([]);
    expect(last.textContent).toContain("src/pay.ts, line 7 · not in these changes");
    fireEvent.click(within(last).getByRole("button", { name: /^Fix it/ }));
    // After the last one the list is back, at the one you answered.
    expect((await row("Pay can fail")).getAttribute("aria-current")).toBe("true");
    expect(tick).toHaveBeenCalledTimes(3);
    expect(filesShown()).toHaveLength(2);
    expect(onChat).not.toHaveBeenCalled();
  });

  it("marks no file viewed but the one whose change shows", async () => {
    await start([by("team-review", OFF, NO_TITLE)]);
    pressZen();
    await alone("Pay can fail");
    press("v");
    press("j");
    await alone("Page has no title");
    act(() => document.querySelector<HTMLElement>(".kd-one-finding")?.focus());
    press("v");
    press("Escape");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/page.ts" }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/a.ts" }).checked).toBe(false);
  });

  it("goes on and back without an answer, and not while a key is held", async () => {
    const { tick } = await start();
    pressZen();
    await alone("New breaks old");
    press("j");
    await alone("Page has no title");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Enter", repeat: true });
    press("k");
    await alone("New breaks old");
    expect(tick).not.toHaveBeenCalled();
  });

  it("starts at the first from the chat, and goes back there when you leave or are done", async () => {
    const { onChat, now } = await start();
    await pick("Pay can fail");
    now(three, { ask: "one-at-a-time", onChat });
    await alone("New breaks old");
    press("Escape");
    expect(onChat).toHaveBeenCalledOnce();
    now(three, { ask: null, onChat });
    now([by("team-review", NO_TITLE)], { ask: "one-at-a-time", onChat });
    expect((await alone("Page has no title")).textContent).toContain("Then back to the chat");
    press("Enter");
    expect(onChat).toHaveBeenCalledTimes(2);
  });

  it("changes what Claude is told of one in its place, and doesn't leave it half written", async () => {
    const { tick } = await start();
    pressZen();
    const first = await alone("New breaks old");
    press("e");
    const box = await within(first).findByRole("textbox", { name: "What Claude is told of: New breaks old" });
    writeIn(box, "Keep old.");
    act(() => first.focus());
    press("j");
    await alone("New breaks old");
    expect(document.activeElement).toBe(within(first).getByRole("textbox"));
    fireEvent.click(within(first).getByRole("button", { name: /^Save/ }));
    expect(tick).toHaveBeenCalledExactlyOnceWith("1", "team-review", 1, true, "Keep old.");
    expect(within(first).getByRole("button", { name: /^Fix it/ })).toBeTruthy();
  });

  it("gives way to all changes when you go to what it hides", async () => {
    const { send } = await start();
    pressZen();
    await alone("New breaks old");
    press("c");
    writeIn(await screen.findByRole("textbox", { name: /^Comment on src\/a.ts/ }), "Is it?");
    act(() => document.querySelector<HTMLElement>(".kd-one-finding")?.focus());
    press("j");
    await alone("Page has no title");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Enter", metaKey: true, shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    expect(filesShown()).toHaveLength(2);
    expect(heldBy(screen.getByRole("textbox", { name: /^Comment on src\/a.ts/ }))).toBe("Is it?");
  });

  it("ends when the findings are put away, and leaves its key to zen mode while the files are listed", async () => {
    const { now, onZen } = await start();
    pressZen();
    await alone("New breaks old");
    now([]);
    expect(filesShown()).toHaveLength(2);
    now([by("team-review", BLOCKS)]);
    fireEvent.click(button(/^Files/));
    pressZen();
    expect(onZen).toHaveBeenLastCalledWith({ where: "change 1 of 2", scope: "Since my review" });
  });
});
