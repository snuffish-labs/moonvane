// @vitest-environment jsdom
import type { UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { ChatColumn } from "../../../src/renderer/chat/ChatColumn.js";
import type { EmptyActions } from "../../../src/renderer/chat/EmptySession.js";
import type { ChatSlotProps } from "../../../src/renderer/session/types.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const NOTHING: SessionFolder = {
  branch: null,
  uncommitted: 0,
  files: [],
  earlier: 0,
  last: null,
};
const FULL: SessionFolder = {
  branch: "main",
  uncommitted: 5,
  files: ["src/vat.ts", "src/total.ts", "email.tsx"],
  earlier: 8,
  last: {
    sessionId: "past",
    title: "Cart total rounding",
    at: Date.now() - 3_600_000,
    result: "The **order total** is now rounded once.",
    end: "done",
  },
};

const subagents: ChatSlotProps["subagents"] = {
  list: [],
  stop: undefined,
  note: vi.fn(),
  noteSent: null,
  shown: null,
  show: () => undefined,
  pane: (c) => c,
};

const others = {
  send: vi.fn(),
  sendBeside: vi.fn(),
  stop: vi.fn(),
  sendQueuedNow: vi.fn(),
  covered: false,
  deleteQueued: vi.fn(),
  attach: vi.fn(),
  removeAttachment: vi.fn(),
  replaceAttachment: vi.fn(),
  answer: vi.fn(),
  onReview: vi.fn(),
  onOpenHandoff: vi.fn(),
  askPhase: vi.fn(),
  onWriteHandoff: vi.fn(),
  onReviewPlan: vi.fn(),
  onAsked: vi.fn(),
  onStop: vi.fn(),
  watchPhases: () => () => {},
  follow: { watch: () => () => {}, link: vi.fn(), move: vi.fn(), answer: vi.fn() },
  watchWaits: () => () => {},
};

/** The chat, its draft held as the session view does. */
function Chat({
  messages,
  live,
  visible = true,
  bare = false,
  working = false,
  loaded = true,
  empty,
}: Pick<ChatSlotProps, "messages" | "live"> & {
  visible?: boolean;
  bare?: boolean;
  working?: boolean;
  loaded?: boolean;
  empty: EmptyActions;
}) {
  const [draft, setDraft] = useState("");
  return (
    <ChatColumn
      {...others}
      messages={messages}
      busy={working}
      working={working}
      queued={[]}
      live={live}
      loaded={loaded}
      visible={visible}
      stopped={false}
      starting={false}
      draft={draft}
      setDraft={setDraft}
      rewind={undefined}
      commands={[]}
      history={[]}
      attachments={[]}
      focusSignal={0}
      cards={[]}
      subagents={subagents}
      handoff={undefined}
      onItsOwn={false}
      errors={[]}
      empty={empty}
      bare={bare}
    />
  );
}

/** An empty session in a folder that reads as `folder`; `start` gives it its first message. */
async function empty(folder: Promise<SessionFolder>, live = true, loaded = true) {
  const actions = {
    cwd: "/Users/me/work/shop-web",
    read: vi.fn(() => folder),
    onReview: vi.fn(),
    onContinue: vi.fn(async () => {}),
  };
  const hi: UIMessage = { id: "u", role: "user", parts: [{ type: "text", content: "Hi" }] };
  const view = render(<Chat messages={[]} live={live} loaded={loaded} empty={actions} />);
  await act(async () => {});
  return {
    ...actions,
    start: () => view.rerender(<Chat messages={[hi]} live={live} empty={actions} />),
    work: () => view.rerender(<Chat messages={[hi]} live={live} working empty={actions} />),
    show: (visible: boolean) => view.rerender(<Chat messages={[]} live={live} visible={visible} empty={actions} />),
  };
}
const box = () => screen.getByLabelText<HTMLTextAreaElement>("Message Claude");
const rows = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

describe("an empty session", () => {
  it("stays bare in a session whose message box says what to begin with", async () => {
    const actions = { cwd: "/Users/me/work/shop-web", read: vi.fn(async () => FULL), onReview: vi.fn() };
    const view = render(<Chat messages={[]} live bare empty={{ ...actions, onContinue: vi.fn(async () => {}) }} />);
    await act(async () => {});
    expect(actions.read).not.toHaveBeenCalled();
    expect(view.container.textContent).not.toContain("shop-web");
  });

  it("fills the message box from a starter and puts the focus there, ready to go on writing", async () => {
    await empty(Promise.resolve(NOTHING));
    fireEvent.click(screen.getByRole("button", { name: /Help me debug/ }));
    expect(box().value).toBe("Help me trace why ");
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe(box().value.length);
  });

  it("keeps the message box, its draft and its focus when the first message makes it a chat", async () => {
    const { start } = await empty(Promise.resolve(FULL));
    const before = box();
    before.focus();
    fireEvent.change(before, { target: { value: "And then" } });
    start();
    expect(screen.queryByRole("heading", { name: /What’s next/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Map this folder/ })).toBeNull();
    expect(box()).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(box().value).toBe("And then");
  });

  it("leaves the scroll to the reader until the first message, then follows the log's end", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    const height = vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
    const resizes = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private fn: () => void) {}
        // The log's own height, not what is drawn in it.
        observe = (el: Element) => el.classList.contains("kd-chat") && resizes.add(this.fn);
        disconnect() {}
      },
    );
    onTestFinished(() => {
      scrolled.mockRestore();
      height.mockRestore();
      vi.unstubAllGlobals();
    });
    const resize = () => {
      for (const fn of resizes) fn();
    };
    const { start } = await empty(Promise.resolve(NOTHING));
    fireEvent.change(box(), { target: { value: "Round the total" } });
    resize();
    expect(scrolled).not.toHaveBeenCalled();
    start();
    expect(scrolled).toHaveBeenCalled();
    scrolled.mockClear();
    resize();
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("names the folder and branch, the last session's result and the files not committed", async () => {
    const { onReview, onContinue } = await empty(Promise.resolve(FULL));
    screen.getByRole("heading", { name: "What’s next in shop-web?" });
    screen.getByText("~/work/shop-web on main");
    expect(rows()).toEqual([
      "Cart total roundingThe order total is now rounded once.1h agoContinue",
      "±5 files not committedvat.ts, total.ts, email.tsx and 2 moreReview",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Continue Cart total rounding" }));
    await act(async () => {});
    expect(onContinue).toHaveBeenCalledWith("past");
    fireEvent.click(screen.getByRole("button", { name: "Review the files not committed" }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("draws a star for each earlier session, up to 18, hidden from screen readers", async () => {
    const drawn = () => document.querySelectorAll(".kd-sky-star, .kd-sky-newest").length;
    for (const [earlier, count] of [
      [1, 1],
      [8, 8],
      [40, 18],
    ] as const) {
      await empty(Promise.resolve({ ...FULL, earlier }));
      expect(drawn()).toBe(count);
      expect(document.querySelector(".kd-sky-star, .kd-sky-newest")?.closest("[aria-hidden]")).not.toBeNull();
      cleanup();
    }
    await empty(Promise.resolve(NOTHING));
    expect(drawn()).toBe(0);
  });

  it("leaves out each row with nothing to show", async () => {
    await empty(Promise.resolve(NOTHING));
    expect(screen.queryByRole("list", { name: "In this folder" })).toBeNull();
    screen.getByText("~/work/shop-web");
    cleanup();
    await empty(Promise.resolve({ ...FULL, last: null, uncommitted: 1, files: ["a.ts"] }));
    expect(rows()).toEqual(["±1 file not committeda.tsReview"]);
    cleanup();
    await empty(Promise.resolve({ ...FULL, uncommitted: 0, files: [] }));
    expect(rows()).toHaveLength(1);
  });

  it("says how a last session that didn't finish ended", async () => {
    const last = FULL.last as NonNullable<SessionFolder["last"]>;
    await empty(Promise.resolve({ ...FULL, uncommitted: 0, last: { ...last, end: "stopped" } }));
    expect(rows()[0]).toContain("You stopped it.");
    cleanup();
    await empty(Promise.resolve({ ...FULL, uncommitted: 0, last: { ...last, end: "error" } }));
    expect(rows()[0]).toContain("Ended with an error.");
  });

  it("shows why the folder couldn't be read, or the session continued", async () => {
    await empty(Promise.reject(new Error("git status failed")));
    expect(screen.getByRole("alert").textContent).toContain("git status failed");
    cleanup();
    const { onContinue } = await empty(Promise.resolve(FULL));
    onContinue.mockRejectedValueOnce(new Error("The folder is gone"));
    fireEvent.click(screen.getByRole("button", { name: "Continue Cart total rounding" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't continue Cart total rounding: The folder is gone",
    );
  });

  it("still says why a session couldn't be continued when a read took its row away while it was starting", async () => {
    const { read, onContinue } = await empty(Promise.resolve(FULL));
    let fail: (err: Error) => void = () => {};
    onContinue.mockReturnValueOnce(
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue Cart total rounding" }));
    read.mockResolvedValueOnce({ ...FULL, last: null });
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(screen.queryByRole("button", { name: "Continue Cart total rounding" })).toBeNull();
    await act(async () => fail(new Error("It never got ready")));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't continue Cart total rounding: It never got ready");
  });

  it("says which part of the folder couldn't be read, beside what could", async () => {
    await empty(Promise.resolve({ ...FULL, branch: null, uncommitted: 0, files: [], gitError: "git status failed" }));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read this folder's changes: git status failed");
    expect(rows()).toHaveLength(1);
    cleanup();
    await empty(Promise.resolve({ ...FULL, earlier: 0, last: null, sessionsError: "No permission" }));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read this folder's sessions: No permission");
    expect(rows()).toEqual([expect.stringContaining("5 files not committed")]);
  });

  it("reads the folder again when it is shown again or the window gets the focus, keeping what it shows", async () => {
    const { read, show } = await empty(Promise.resolve(FULL));
    show(false);
    expect(read).toHaveBeenCalledTimes(1);
    let answer: (folder: SessionFolder) => void = () => {};
    read.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    show(true);
    expect(read).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(2);
    await act(async () => answer({ ...FULL, uncommitted: 0, files: [] }));
    expect(rows()).toHaveLength(1);
    read.mockResolvedValueOnce(NOTHING);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(read).toHaveBeenCalledTimes(3);
    expect(rows()).toHaveLength(0);
  });

  it("reads the folder once the session is connected", async () => {
    const { read } = await empty(Promise.resolve(FULL), false);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("the moon of an empty session", () => {
  /** What was asked to move, oldest first, by class, and a way to end each move. */
  let moved: { what: string | null; end: () => void }[];
  let cancelled: number;
  const animate = Element.prototype.animate;
  const names = () => moved.map((m) => m.what);

  beforeEach(() => {
    moved = [];
    cancelled = 0;
    Element.prototype.animate = function (this: Element) {
      const move = { onfinish: () => undefined, cancel: () => cancelled++ };
      moved.push({ what: this.getAttribute("class"), end: () => move.onfinish() });
      return move as unknown as Animation;
    };
    vi.stubGlobal("matchMedia", windowOf(true));
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
  });
  afterEach(() => {
    cleanup();
    Element.prototype.animate = animate;
    vi.unstubAllGlobals();
  });
  const ghost = () => document.querySelector(".kd-sky-leaving");

  it("rises once, and its vane sways one sway at a time while you type", async () => {
    await empty(Promise.resolve(NOTHING));
    expect(names()).toEqual(["kd-sky-moon"]);
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    fireEvent.change(box, { target: { value: "G" } });
    fireEvent.change(box, { target: { value: "Gi" } });
    expect(names()).toEqual(["kd-sky-moon", "kd-spark-moon kd-sky-vane"]);
    moved[1]?.end();
    fireEvent.change(box, { target: { value: "Gift" } });
    expect(moved).toHaveLength(3);
  });

  it("becomes the Spark beside Working when you send, though Claude starts a moment later", async () => {
    const { start, work } = await empty(Promise.resolve(NOTHING));
    start();
    expect(ghost()?.querySelector("svg")?.children).toHaveLength(1);
    expect((ghost() as HTMLElement).inert).toBe(true);
    moved = [];
    work();
    expect(cancelled).toBe(1);
    expect(names()).toEqual(["kd-spark", "kd-sky-face", "kd-sky-picture"]);
    moved.at(-1)?.end();
    expect(ghost()).toBeNull();
  });

  it("sets when Claude doesn't start", async () => {
    const { start } = await empty(Promise.resolve(NOTHING));
    moved = [];
    start();
    moved.find((m) => m.what === "kd-sky-picture")?.end();
    expect(ghost()).toBeNull();
  });

  it("is not there until the session has loaded, and so not for one with messages, and doesn't move with reduced motion", async () => {
    const { start: load } = await empty(Promise.resolve(NOTHING), true, false);
    expect(document.querySelector(".kd-sky-moon")).toBeNull();
    load();
    expect([ghost(), moved]).toEqual([null, []]);
    cleanup();
    moved = [];
    vi.stubGlobal("matchMedia", windowOf(false));
    const { start } = await empty(Promise.resolve(NOTHING));
    start();
    expect([ghost(), moved]).toEqual([null, []]);
  });
});
