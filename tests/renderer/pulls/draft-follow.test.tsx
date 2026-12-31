// @vitest-environment jsdom
// What a push does to your drafts, and changing one in place (issue 1861).

import type { PostOutcome, PullIteration, PushRange } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { draftsKey, type PullDraft, readDrafts, writeDrafts } from "../../../src/renderer/pulls/drafts.js";
import { standOf } from "../../../src/renderer/pulls/follow.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { BOX, commentOnLine } from "../../helpers/code-lines.js";
import {
  after,
  before,
  draft,
  drafts,
  EMPTY,
  HEADS,
  LOGS,
  PATH,
  pull,
  pushed,
  pushes,
  WAIT,
} from "../../helpers/followed-drafts.js";
import { openFiles } from "../../helpers/open-files.js";
import { rightClick } from "../../helpers/right-click.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { heldBy, writeIn } from "../../helpers/write-in.js";

beforeEach(() => void vi.stubGlobal("matchMedia", windowOf(false)));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const none = () => Promise.reject(new Error("Not in this test"));
const key = draftsKey(pull);
const changes = async (_: unknown, range?: PushRange) => [
  range?.from === 1 ? pushed : range?.to === 1 ? before : after,
];

type Props = ComponentProps<typeof PullReview>;
function review(kept: PullDraft[], over: Partial<Props> = {}) {
  writeDrafts(key, kept);
  const props: Props = {
    ...{ pull, now: Date.parse("2026-12-28T12:00:00Z"), syncedAt: "2026-12-28T11:58:00Z" },
    ...{
      diff: changes,
      iterations: async () => pushes,
      pushRead: none,
      lines: async () => [],
      threads: async () => [],
    },
    ...{ post: none, onReviewing: () => undefined, readYours: undefined, onBack: () => undefined },
    ...over,
  };
  const view = render(<PullReview {...props} />);
  openFiles();
  return { rerender: (now: Partial<Props>) => view.rerender(<PullReview {...props} {...now} />) };
}
const card = async (text: string) => (await screen.findByText(text)).closest("article") as HTMLElement;
/** The code of the line a card stands under. */
const over = (el: HTMLElement) =>
  el.closest(".kd-review-span")?.previousElementSibling?.querySelector(".kd-diff-code")?.textContent;
const others = () => screen.queryByRole("region", { name: "Your other drafts" });
const press = (el: HTMLElement, name: string | RegExp) => fireEvent.click(within(el).getByRole("button", { name }));
const edit = async (text: string) => {
  const el = await card(text);
  within(el).getByRole("button", { name: "Edit" }).focus();
  press(el, "Edit");
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Edit your draft" });
};

it("keeps each draft under its line after a push, and says where it was", async () => {
  review(drafts);
  const log = await card(LOGS);
  expect(log.textContent).toContain("was line 10");
  expect(over(log)).toContain("retrying");
  expect(over(await card(EMPTY))).toContain("const total");
  // Showing them changes nothing of what is posted.
  expect(readDrafts(key)).toEqual(drafts);
});

it("has one whose line changed wait above the files, with its old code and a way to the line now", async () => {
  review(drafts);
  await card(WAIT);
  const waits = others() as HTMLElement;
  expect(waits.textContent).toContain(`${PATH}, line 15 · line changed after you wrote it`);
  expect(waits.textContent).toContain("await sleep(30_000)");
  expect(waits.textContent).toContain("Goes on the version you read, so Anna sees what it was about.");
  expect(waits.textContent).not.toContain(LOGS);
  press(waits, "Show the line now");
  await waitFor(() => expect(document.activeElement?.textContent).toContain("await sleep(minutes(attempt))"));
  press(waits, "Discard");
  expect(others()).toBeNull();
  expect(readDrafts(key)).toEqual(drafts.slice(0, 2));
});

it("posts each draft from the line and the commit it was written on, wherever it shows", async () => {
  const post = vi.fn(async (..._: Parameters<Props["post"]>): Promise<PostOutcome> => {
    return { posted: 3, settled: 0, error: null, unsure: false };
  });
  review(drafts, { post });
  const box = await edit(LOGS);
  writeIn(box, "Log the attempt's number.");
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
  const sheet = within(await screen.findByRole("dialog"));
  fireEvent.click(sheet.getByRole("radio", { name: /^Approve(?! with)/ }));
  fireEvent.click(sheet.getByRole("button", { name: /^Post 3 comments/ }));
  await waitFor(() => expect(post).toHaveBeenCalled());
  expect(post.mock.calls[0]?.[1].map(({ line, head, text }) => ({ line, head, text }))).toEqual([
    { line: 10, head: HEADS[0], text: "Log the attempt's number." },
    { line: 12, head: HEADS[0], text: EMPTY },
    { line: 15, head: HEADS[0], text: WAIT },
  ]);
});

it("changes a draft's words in place, with no push too: Save keeps them, Esc doesn't", async () => {
  const own = draft(14, LOGS, "", { head: HEADS[1], me: "someone" });
  review([own]);
  let box = await edit(LOGS);
  expect(document.activeElement).toBe(box);
  writeIn(box, "Other words");
  fireEvent.keyDown(box, { key: "Escape" });
  expect(await card(LOGS)).toBeTruthy();
  expect(readDrafts(key)).toEqual([own]);
  box = await edit(LOGS);
  writeIn(box, " ");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Save/ }).disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  writeIn(box, "Better words");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  expect(over(await card("Better words"))).toContain("retrying");
  expect(readDrafts(key)).toEqual([{ ...own, text: "Better words" }]);
});

it("keeps what you typed when another is edited, and lists it in Finish review", async () => {
  review(drafts);
  writeIn(await edit(LOGS), "First again");
  writeIn(await edit(WAIT), "Third again");
  fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
  const sheet = await screen.findByRole("dialog");
  expect(sheet.textContent).toContain("First again");
  expect(sheet.textContent).toContain("Third again");
  expect(readDrafts(key).map((d) => d.line)).toEqual([10, 12, 15]);
});

it("holds what you type while a push comes in, and moves the box with its line", async () => {
  const at = { ...pull, head: HEADS[0] as string };
  const list = vi.fn(async () => pushes.slice(0, 1));
  const { rerender } = review(drafts, { pull: at, diff: async () => [before], iterations: list });
  writeIn(await edit(LOGS), "Half a sen");
  rerender({ pull, diff: changes, iterations: async () => pushes });
  await waitFor(() => expect(others()?.textContent).toContain(WAIT));
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Edit your draft" });
  expect(heldBy(box)).toBe("Half a sen");
  expect(document.activeElement).toBe(box);
  expect(box.closest("article")?.textContent).toContain("was line 10");
});

it("edits a reply in its thread", async () => {
  const thread = {
    ...{ id: 7, status: "active" as const, path: PATH, line: 14, removed: false, iteration: null },
    comments: [{ id: 1, author: "Jonas", text: "Which attempt?", published: "2026-12-28T10:00:00Z" }],
  };
  review([draft(14, "The first.", "", { thread: 7 })], { threads: async () => [thread] });
  writeIn(await edit("The first."), "The second.");
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  expect(await card("The second.")).toBeTruthy();
  expect(readDrafts(key)).toMatchObject([{ thread: 7, text: "The second." }]);
});

it("goes from Finish review's Jump to the line where it is now, and to the one that waits", async () => {
  review(drafts);
  await card(LOGS);
  const jump = async (at: number) => {
    fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
    const buttons = within(await screen.findByRole("dialog")).getAllByRole("button", { name: /^Jump/ });
    fireEvent.click(buttons[at] as HTMLElement);
  };
  await jump(0);
  await waitFor(() => expect(document.activeElement?.textContent).toContain("retrying"));
  // The file has another line 15 now, which this one isn't about.
  const scrolled = vi.fn();
  (others() as HTMLElement).scrollIntoView = scrolled;
  await jump(2);
  await waitFor(() => expect(scrolled).toHaveBeenCalled());
});

it("says why it can't place a draft, and never puts it under a line then", async () => {
  review(drafts.slice(0, 1), { iterations: () => Promise.reject(new Error("offline")) });
  await card(LOGS);
  expect(others()?.textContent).toContain("line 10 · couldn't read what was pushed since: offline");
  cleanup();
  review(drafts.slice(0, 1), {
    diff: async (_, range) => (range ? Promise.reject(new Error("no blob")) : [after]),
  });
  await card(LOGS);
  expect(others()?.textContent).toContain("couldn't read what was pushed since: no blob");
});

it("puts a comment written on an earlier push's lines on that push", async () => {
  const third: PullIteration = { ...(pushes[1] as PullIteration), id: 3, head: HEADS[2] };
  const all = [...pushes, third];
  review([], { pull: { ...pull, head: HEADS[2] }, iterations: async () => all, diff: changes });
  fireEvent.click(await screen.findByRole("tab", { name: /^Iterations · 3/ }));
  const list = screen.getByRole("tabpanel");
  fireEvent.click(within(list).getAllByRole("button", { name: /Iteration 2|^2/ })[0] as HTMLElement);
  fireEvent.keyDown(document.activeElement ?? list, { key: "t" });
  fireEvent.click(screen.getByRole("button", { name: /^Open in Files/ }));
  const file = await screen.findByRole("article", { name: PATH });
  commentOnLine(14, { within: file });
  writeIn(within(file).getByRole("textbox", BOX), "On the second");
  fireEvent.keyDown(within(file).getByRole("textbox", BOX), { key: "Enter", metaKey: true });
  expect(readDrafts(key)).toMatchObject([{ line: 14, head: HEADS[1] }]);
});

const since = (files: FileDiff[]) => ({ pushes, diffs: new Map([[1, files]]), host: "GitHub" });
const at = (d: PullDraft, files: FileDiff[] = [pushed]) => standOf(d, HEADS[1], since(files));

it("follows a draft into a renamed file, and leaves one in a file the push didn't touch", () => {
  const moved = at(draft(10, LOGS, ""), [{ ...pushed, status: "renamed", oldPath: PATH, path: "src/again.ts" }]);
  expect(moved).toMatchObject({ shown: { path: "src/again.ts", line: 14 }, was: `${PATH}, line 10` });
  const own = draft(3, LOGS, "", { path: "src/other.ts" });
  expect(at(own)).toEqual({ state: "here", shown: own, was: null });
});

it("moves every line of a range, and has one that was broken into wait at its first line", () => {
  expect(at(draft(10, LOGS, "", { end: 12 }))).toMatchObject({ shown: { line: 14, end: 16 }, was: "lines 10–12" });
  expect(at(draft(8, LOGS, "", { end: 10 }))).toMatchObject({
    ...{ state: "waits", why: "lines changed after you wrote it", near: { path: PATH, line: 8 } },
  });
});

it("has a draft wait when its file or push is gone, on a removed line, or from an unknown or later push", () => {
  const why = (d: PullDraft, files?: FileDiff[]) => {
    const stand = at(d, files);
    return stand.state === "waits" ? stand.why : stand.state;
  };
  const own = draft(10, LOGS, "");
  expect(why(own, [{ ...pushed, status: "deleted" }])).toBe("file deleted after you wrote it");
  expect(why({ ...own, head: "gone" })).toBe("GitHub doesn't list the push it was written on");
  expect(why({ ...own, head: null })).toBe("not known which push it was written on");
  expect(why({ ...own, removed: true })).toBe("on a removed line, which can't be followed past a push");
  const later = standOf({ ...own, head: HEADS[1] }, HEADS[0], since([pushed]));
  expect(later).toMatchObject({ state: "waits", why: "written on a later push than the one shown" });
});

it("shows what stands after the cut when nothing was put in a changed line's place", () => {
  const cut = { ...pushed, hunks: pushed.hunks.map((h) => ({ ...h, lines: h.lines.filter((l) => l.new !== 19) })) };
  expect(at(draft(15, WAIT, ""), [cut])).toMatchObject({ near: { line: 20 } });
});

it("edits and discards a draft from its right-click menu, in the diff and above the files", async () => {
  review(drafts);
  let menu = await rightClick(await card(LOGS), /^Your draft$/);
  expect(menu.rows).toEqual(["Edit", "Discard"]);
  // Only the draft's menu, not the lines' it stands in.
  expect(screen.getAllByRole("menu")).toHaveLength(1);
  menu.pick(/^Edit/);
  const box = await screen.findByRole("textbox", { name: "Edit your draft" });
  // Its box has its own buttons.
  fireEvent.contextMenu(box.closest("article") as HTMLElement);
  expect(screen.queryByRole("menuitem", { name: "Discard" })).toBeNull();
  fireEvent.keyDown(box, { key: "Escape" });
  menu = await rightClick(await card(WAIT), /^Your draft$/);
  expect(menu.rows).toEqual(["Edit", "Show the line now", "Discard"]);
  menu.pick(/^Discard/);
  expect(readDrafts(key)).toEqual(drafts.slice(0, 2));
  (await rightClick(await card(LOGS), /^Your draft$/)).pick(/^Discard/);
  expect(readDrafts(key)).toEqual(drafts.slice(1, 2));
});

it("opens the box in Files when Edit is picked on a draft's row in Threads", async () => {
  review(drafts);
  await card(LOGS);
  fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
  const row = screen.getByText(LOGS).closest("li") as HTMLElement;
  const menu = await rightClick(row, new RegExp(PATH));
  expect(menu.rows).toEqual(["Edit", "Show in Files", "Discard"]);
  menu.pick(/^Edit/);
  expect(heldBy(await screen.findByRole("textbox", { name: "Edit your draft" }))).toBe(LOGS);
  expect(screen.getByRole("tab", { name: /^Files/ }).getAttribute("aria-selected")).toBe("true");
});
