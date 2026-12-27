// @vitest-environment jsdom
// Zen mode in a session's Review (plan ZS2): one change at a time, what can be done with it, and the end that answers Claude.

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionReview } from "../../../src/renderer/ask/SessionReview.js";
import { TOGGLE_ZEN } from "../../../src/renderer/review/toggle-zen.js";
import { BOX, cursorLine } from "../../helpers/code-lines.js";
import { pressKey } from "../../helpers/press-key.js";
import { running } from "../../helpers/running-session.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowOf(false));
  Range.prototype.getClientRects = () => [new DOMRect(0, 0, 1, 0)] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const hunk = (at: number, text: string): FileDiff["hunks"][number] => ({
  ...{ oldStart: at, oldLines: 1, newStart: at, newLines: 2, section: "" },
  lines: [
    { kind: "context", old: at, new: at, text: `// ${text}` },
    { kind: "add", new: at + 1, text },
  ],
});
const file = (path: string, ...hunks: FileDiff["hunks"]): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: hunks.length, removed: 0, hunks },
  blob: `${path} ${hunks.map((h) => h.lines[1]?.text).join()}`,
});
const RETRY = hunk(3, "retry()");
const WAIT = hunk(40, "wait()");
const FILES = [
  file("src/pay.ts", RETRY, WAIT),
  file("src/pool.ts", hunk(8, "decline()")),
  file("package-lock.json", hunk(1, "lock")),
];

type Props = ComponentProps<typeof SessionReview>;
let nextLink = 0;
async function open(over: Partial<Props> = {}, first = FILES) {
  let files = first;
  const send = vi.fn<(text: string) => void>();
  const onChat = vi.fn();
  const onZen = vi.fn<NonNullable<Props["onZen"]>>();
  const props: Props = {
    ...{ claude: running([]).claude, stopped: false, mac: true, sessionId: "s", link: `zen-${nextLink++}` },
    ...{ newer: async () => 0, reviewed: async () => undefined, lines: async () => [] },
    diff: async () => files,
    revert: async (_, path, h) => {
      files = files.map((f) => (f.path === path ? file(path, ...f.hunks.filter((x) => x !== h)) : f));
      files = files.filter((f) => f.hunks.length > 0);
    },
    open: () => Promise.reject(new Error("No editor")),
    ...{ send, onChat, onZen },
    ...over,
  };
  const view = render(<SessionReview {...props} />);
  if (first.length > 0) await screen.findByRole("article", { name: first[0]?.path ?? "" });
  const again = (next: Partial<Props>) => view.rerender(<SessionReview {...props} {...next} />);
  return { send, onChat, again, at: () => onZen.mock.lastCall?.[0], unmount: view.unmount };
}

const review = () => screen.getByRole("region", { name: "Review changes" });
const press = (...keys: string[]) => {
  for (const key of keys) pressKey(key, document.activeElement === document.body ? review() : undefined);
};
/** The code of the change that shows, or of all of them out of zen mode. */
const shown = () =>
  [...document.querySelectorAll(".kd-review-file:not([hidden]) .kd-review-hunk:not([hidden]) .kd-review-row")]
    .map((row) => row.querySelector(".kd-diff-code")?.textContent ?? "")
    .filter((text) => !text.startsWith("//"));
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const comment = (text: string) => {
  press("c");
  fireEvent.change(screen.getByRole("textbox", BOX), { target: { value: text } });
  pressKey("Mod+Enter", screen.getByRole("textbox", BOX));
};

describe("zen mode in a session's Review", () => {
  it("shows one change at a time, says which to the window, and comes out at its line", async () => {
    const { at } = await open();
    expect(at()).toEqual({ where: null, scope: "Since my review" });
    press("Shift+Z");
    expect([shown(), at()?.where]).toEqual([["retry()"], "change 1 of 3"]);
    // Neither the bar with the scopes nor the file list is around it.
    expect(screen.queryByRole("button", { name: "Whole session" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    press("j");
    expect(shown()).toEqual(["wait()"]);
    fireEvent.click(button(/^Next change/));
    expect([shown(), at()?.where]).toEqual([["decline()"], "change 3 of 3"]);
    press("k", "Escape");
    expect(at()?.where).toBeNull();
    expect([shown().length, cursorLine()]).toEqual([3, "src/pay.ts 41"]);
    act(() => void window.dispatchEvent(new Event(TOGGLE_ZEN)));
    expect(shown()).toEqual(["wait()"]);
  });

  it("groups the bars by file, and names only the file you are in when there are many", async () => {
    const names = () => [...document.querySelectorAll(".kd-zen-part-name")].map((el) => el.textContent);
    const { unmount } = await open();
    press("Shift+Z");
    expect(names()).toEqual(["pay.ts", "pool.ts"]);
    expect(
      [...document.querySelectorAll(".kd-zen-part")].map(
        (el) => el.querySelectorAll("[data-state], .kd-zen-bars > span").length,
      ),
    ).toEqual([2, 1]);
    unmount();
    await open(
      {},
      Array.from({ length: 12 }, (_, i) => file(`src/a${10 + i}.ts`, hunk(1, `a${i}()`))),
    );
    press("Shift+Z", "j");
    expect(names()).toEqual(["a11.ts"]);
  });

  it("marks a file viewed once each change of it has shown, and leaves it open", async () => {
    await open();
    press("Shift+Z", "j", "j");
    press("Escape");
    const box = (path: string) => screen.getAllByRole<HTMLInputElement>("checkbox", { name: `Viewed ${path}` })[0];
    expect([box("src/pay.ts")?.checked, box("src/pool.ts")?.checked]).toEqual([true, false]);
    press("Shift+Z", "k");
    expect(shown()).toEqual(["wait()"]);
  });

  it("takes the change back once you say so, and shows the next in its place", async () => {
    const { at } = await open();
    press("Shift+Z");
    fireEvent.click(button(/^Revert$/));
    screen.getByText("Revert this change?");
    fireEvent.click(button(/^Revert$/));
    await waitFor(() => expect(at()?.where).toBe("change 1 of 2"));
    expect(shown()).toEqual(["wait()"]);
    // Its file's last one: the next is in another file.
    fireEvent.click(button(/^Revert$/));
    fireEvent.click(button(/^Revert$/));
    await waitFor(() => expect(at()?.where).toBe("change 1 of 1"));
    expect(shown()).toEqual(["decline()"]);
  });

  it("shows the next change after one in the middle is taken back, not the first unviewed", async () => {
    const { at } = await open({}, [
      file("src/a.ts", hunk(1, "a()")),
      file("src/b.ts", hunk(1, "b()")),
      file("src/c.ts", hunk(1, "c()")),
    ]);
    press("Shift+Z", "j");
    // It was read and then unmarked, so it is the first that isn't viewed.
    press("k", "v", "j");
    fireEvent.click(button(/^Revert$/));
    fireEvent.click(button(/^Revert$/));
    await waitFor(() => expect(at()?.where).toBe("change 2 of 2"));
    expect(shown()).toEqual(["c()"]);
  });

  it("counts what you read before a change was taken back, and starts the next one at its top", async () => {
    const { at } = await open({}, [file("src/pay.ts", RETRY, WAIT, hunk(80, "stop()"))]);
    press("Shift+Z", "j");
    fireEvent.click(button(/^Revert$/));
    fireEvent.click(button(/^Revert$/));
    await waitFor(() => expect(shown()).toEqual(["stop()"]));
    expect(cursorLine()).toBe("src/pay.ts 81");
    press("j");
    expect(at()?.where).toBe("all read");
    screen.getByText("1 of 1 file viewed");
  });

  it("stays at the change you read when Claude changes the file around it", async () => {
    let files = [file("src/pay.ts", RETRY, WAIT)];
    const { again, at } = await open({ diff: async () => files });
    press("Shift+Z", "j");
    files = [file("src/pay.ts", hunk(1, "log()"), RETRY, WAIT)];
    again({ diff: async () => files, shown: false });
    again({ diff: async () => files, shown: true });
    await waitFor(() => expect(at()?.where).toBe("change 3 of 3"));
    expect(shown()).toEqual(["wait()"]);
  });

  it("keeps a comment you are writing from Revert and from the verdict, and says so", async () => {
    const { send } = await open();
    press("Shift+Z", "c");
    fireEvent.change(screen.getByRole("textbox", BOX), { target: { value: "Why three" } });
    fireEvent.click(button(/^Next change/));
    expect(button(/^Revert$/).disabled).toBe(true);
    fireEvent.click(button(/^Next change/));
    fireEvent.click(button(/^Finish reading/));
    screen.getByText(/The one you are writing isn't added yet/);
    fireEvent.click(button(/^Approve/));
    expect(send).not.toHaveBeenCalled();
    expect([shown(), (document.activeElement as HTMLTextAreaElement).value]).toEqual([["retry()"], "Why three"]);
  });

  it("says why a change couldn't be taken back", async () => {
    await open({ revert: () => Promise.reject(new Error("The file has changed")) });
    press("Shift+Z");
    fireEvent.click(button(/^Revert$/));
    fireEvent.click(button(/^Revert$/));
    // Also when you have gone on meanwhile.
    press("j");
    expect((await screen.findByRole("alert")).textContent).toContain("The file has changed");
    expect(shown()).toEqual(["wait()"]);
  });

  it("leaves another session's file without Revert, and says whose it is", async () => {
    const [mine, theirs] = FILES as [FileDiff, FileDiff];
    await open({}, [mine, { ...theirs, editors: { session: false, others: ["Fix the pool"] } } as FileDiff]);
    press("Shift+Z");
    expect(screen.queryByText("Not from this session")).toBeNull();
    press("j", "j");
    screen.getByText("Not from this session");
    expect(screen.queryByRole("button", { name: /^Revert$/ })).toBeNull();
  });

  it("asks Claude about the change that shows, in a box under it", async () => {
    const { onChat } = await open();
    press("Shift+Z", "j");
    pressKey("Mod+L", review());
    await waitFor(() => expect(document.querySelector(".kd-review-file:not([hidden]) .kd-ask-under")).not.toBeNull());
    expect(onChat).not.toHaveBeenCalled();
  });

  it("ends with what you did, and sends your comments", async () => {
    const { send, at } = await open();
    press("Shift+Z");
    comment("Why three?");
    // Under the change, with its line.
    expect(document.querySelector(".kd-zen-said")?.textContent).toMatch(/You.*4.*Why three\?/);
    press("j", "j", "j");
    expect(at()?.where).toBe("all read");
    screen.getByRole("heading", { name: "You have read all 3 changes" });
    screen.getByText("One comment is ready to send to Claude.");
    screen.getByText("2 of 2 files viewed");
    expect([...document.querySelectorAll(".kd-zen-end li")].map((li) => li.textContent)).toEqual([
      "✓pay.ts · lines 3–41 comment drafted",
      "✓pay.ts · lines 40–41Read",
      "✓pool.ts · lines 8–9Read",
    ]);
    fireEvent.click(button(/^Request changes · 1/));
    expect(send.mock.lastCall?.[0]).toContain("Why three?");
    // The review is answered, so the next one starts as any does.
    await waitFor(() => expect(at()?.where).toBeNull());
  });

  it("approves at the end without comments, and says there what the verdict doesn't answer", async () => {
    const { send } = await open({ approvalWaiting: "Bash" });
    press("Shift+Z");
    expect(screen.queryByText(/Approve Bash/)).toBeNull();
    press("j", "j", "j");
    screen.getByText(/Approve Bash/);
    screen.getByText("You have no comments for Claude.");
    expect(screen.queryByRole("button", { name: /^Request changes/ })).toBeNull();
    pressKey("Mod+Enter", review());
    expect(send).toHaveBeenCalledOnce();
  });

  it("shows the change the chat asks for, and leaves for lines no change has", async () => {
    const failed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const whole = ["", "", "", "", "", "", "", "", "", "far()"];
    const { again, at } = await open({ lines: async () => whole });
    press("Shift+Z");
    again({ ask: { path: "src/pool.ts" } });
    await waitFor(() => expect(at()).toEqual({ where: "change 3 of 3", scope: "Whole session" }));
    expect(shown()).toEqual(["decline()"]);
    again({ ask: { asked: { path: "src/pay.ts", line: 41, removed: false }, code: "wait()" } });
    await waitFor(() => expect(shown()).toEqual(["wait()"]));
    again({ ask: { asked: { path: "src/pay.ts", line: 10, removed: false }, code: "far()" } });
    await waitFor(() => expect(at()?.where).toBeNull());
    expect(failed.mock.calls.map(String)).toEqual([]);
    failed.mockRestore();
  });

  it("does nothing with no change to read", async () => {
    const { at } = await open({}, []);
    await screen.findByText(/^No changes in this scope/);
    press("Shift+Z");
    expect(at()?.where).toBeNull();
  });
});
