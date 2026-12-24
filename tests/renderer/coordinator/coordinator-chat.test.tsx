// @vitest-environment jsdom
import { EMPTY_USAGE, type QuestionCard, SAID_FLAG, TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { CoordinatorChat } from "../../../src/renderer/coordinator/CoordinatorChat.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { ChatSlotProps } from "../../../src/renderer/session/types.js";
import type { Waiting } from "../../../src/shared/cards.js";
import "../../helpers/setup-ui-sdk.js";

const NOW = new Date(2026, 11, 23, 9, 32).getTime();
const MINUTE = 60_000;
const time = (at: number) => clockTime(at, NOW);

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["setInterval", "Date"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function snap(id: string, info: Partial<SessionInfo>, more: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    info: { id, cwd: "/work/shop-web", state: "running", startedAt: NOW, ...info },
    ...{ connected: true, unreachable: false, ring: "idle", status: "Idle", since: NOW, usage: EMPTY_USAGE },
    ...{ approval: null, card: null, proposes: null, settings: null, starting: false, reviewIn: null },
    ...more,
  };
}
const co = snap("co", { coordinator: { mode: null, model: null } });
const filter = (more: Partial<SessionSnapshot> = { ring: "working", status: "Working" }) =>
  snap("1", { startedBy: "co", title: "#4211 Date filter", link: "9f2c41d7" }, more);
const upgrade = snap("2", { startedBy: "co", title: "#4220 Dependency upgrade", link: "c81d07f2" });

const text = (content: string): MessagePart => ({ type: "text", content });
const claude = (id: string, ...parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const turn = (at: number): TurnInfo => ({ startedAt: at, endedAt: at, end: "done" });
const you = (id: string, content: string, info?: TurnInfo): UIMessage => ({
  ...{ id, role: "user", parts: [text(content)] },
  metadata: info ? { [TURN_FLAG]: info } : {},
});

const WOKEN = new Date(2026, 11, 23, 8, 58).getTime();
const FACTS = [
  "08:58 [#4220 \\[beta\\] upgrade](session:c81d07f2) ended a turn. Its last answer: “The [versions] are in.”",
  "08:59 [#4300 Gone](session:0badf00d) closed.",
  "and 12 earlier turn ends",
];
const woken = (more: number, info: TurnInfo = turn(WOKEN)): UIMessage => ({
  ...you(`wake-${more}`, FACTS.join("\n")),
  metadata: {
    [TURN_FLAG]: info,
    [SAID_FLAG]: { who: "moonvane", label: "wake", wake: { at: WOKEN, headline: "#4220 ended a turn", more } },
  },
});
const card: QuestionCard = {
  ...{ id: "q", kind: "question" },
  questions: [{ question: "Include it?", header: "End date", multiSelect: false, options: [] }],
};
const asks = (sessionId: string, since = NOW - 2 * MINUTE): Waiting => ({ sessionId, card, since });

function chat(
  messages: UIMessage[],
  more: { sessions?: SessionSnapshot[]; busy?: boolean; waiting?: Waiting[]; self?: Partial<SessionInfo> } = {},
) {
  const self = { ...co, info: { ...co.info, ...more.self } };
  const startAgain = vi.fn<(id: string) => Promise<void>>(async () => undefined);
  let sessions: readonly SessionSnapshot[] = [self, ...(more.sessions ?? [filter(), upgrade])];
  const changed = new Set<() => void>();
  let queue: (waiting: readonly Waiting[]) => void = () => undefined;
  const on = { onOpen: vi.fn(), onNeedsYou: vi.fn() };
  const slot: ChatSlotProps = {
    ...{ messages, busy: more.busy ?? false, working: more.busy ?? false, errors: [], queued: [] },
    ...{ sendQueuedNow: vi.fn(), deleteQueued: vi.fn(), live: true, loaded: true, visible: true },
    ...{ draft: "", rewind: undefined, commands: [], history: [], attachments: [], focusSignal: 0, cards: [] },
    ...{ setDraft: vi.fn(), send: vi.fn(), stop: vi.fn(), attach: vi.fn(), removeAttachment: vi.fn() },
    ...{ replaceAttachment: vi.fn(), answer: vi.fn() },
    stopped: false,
    subagents: { list: [], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c },
  };
  render(
    <CoordinatorChat
      {...slot}
      {...on}
      views={{
        subscribe: (fn) => {
          changed.add(fn);
          return () => changed.delete(fn);
        },
        getSnapshot: () => sessions,
        startAgain,
      }}
      id="co"
      watchQueue={(fn) => {
        queue = fn;
        fn(more.waiting ?? []);
        return () => undefined;
      }}
      empty={{ cwd: "/work/shop-web", read: vi.fn(), onReview: vi.fn(), onContinue: vi.fn() }}
      handoff={undefined}
      onReview={vi.fn()}
      onReviewPlan={vi.fn()}
      onOpenHandoff={vi.fn()}
      askPhase={vi.fn()}
      onWriteHandoff={vi.fn()}
      onItsOwn={false}
      onStop={vi.fn()}
      watchPhases={() => () => undefined}
      watchWaits={() => () => undefined}
      follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
    />,
  );
  return {
    ...on,
    startAgain,
    move: (next: SessionSnapshot[]) =>
      act(() => {
        sessions = [self, ...next];
        for (const fn of changed) fn();
      }),
    wait: (waiting: Waiting[]) => act(() => queue(waiting)),
  };
}

const state = () => document.querySelector(".kd-turn-tail .kd-turn-state, .kd-turn-state")?.textContent;
const rows = () => [...document.querySelectorAll(".kd-reply .kd-lines > li")];
const folds = () => [...document.querySelectorAll(".kd-fold")];
const REPLY = `Nothing needs you.

- [#4211 Date filter](session:9f2c41d7) is reading.
  A question card · since 09:30
- [#4300 Gone](session:0badf00d) was closed.
- Nothing else is open.`;

describe("a coordinator's wake", () => {
  it("says what woke it in few words, and all it was told once opened, with the sessions' links", () => {
    const { onOpen } = chat([woken(2), claude("a", text("Fine."))]);
    expect(screen.getByRole("heading", { name: "MoonVane woke it" })).toBeTruthy();
    const words = screen.getByRole("button", { name: /^08:58.* · #4220 ended a turn and 2 more$/ });
    expect(document.querySelector(".kd-wake-facts")).toBeNull();
    fireEvent.click(words);
    expect(words.getAttribute("aria-expanded")).toBe("true");
    expect([...document.querySelectorAll(".kd-wake-facts > li")].map((li) => li.textContent)).toEqual([
      "08:58 #4220 [beta] upgrade ended a turn. Its last answer: “The [versions] are in.”",
      "08:59 #4300 Gone closed.",
      "and 12 earlier turn ends",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "#4220 [beta] upgrade" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("2");
    expect(screen.queryByRole("button", { name: "#4300 Gone" })).toBeNull();
    fireEvent.click(words);
    expect(document.querySelector(".kd-wake-facts")).toBeNull();
  });

  it("says no more than the one thing that happened", () => {
    chat([woken(0), claude("a", text("Fine."))]);
    expect(screen.getByRole("button", { name: /^08:58.* · #4220 ended a turn$/ })).toBeTruthy();
  });

  it("folds to a row that says it, off your colour", () => {
    chat([woken(2), claude("a", text("Fine.")), you("u", "Go on")]);
    const [row] = folds();
    expect(row?.querySelector(".kd-fold-mine")?.textContent).toContain(
      `MoonVane woke it: ${time(WOKEN)} · #4220 ended a turn and 2 more`,
    );
    expect(row?.getAttribute("data-said")).toBe("moonvane");
  });
});

describe("a coordinator's links", () => {
  it("open their session, on a row with its ring as it is now, and are plain text once it is gone", () => {
    const { onOpen, move } = chat([you("u", "How is it?", turn(NOW)), claude("a", text(REPLY))]);
    const [first, second, third] = rows();
    expect(first?.textContent).toContain("Working: #4211 Date filter is reading.");
    expect(first?.querySelector(".kd-lines-meta")?.textContent).toBe("A question card · since 09:30");
    fireEvent.click(screen.getByRole("button", { name: "#4211 Date filter" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("1");
    expect(second?.textContent).toBe("•#4300 Gone was closed.");
    expect(second?.querySelector("button, svg")).toBeNull();
    expect(third?.textContent).toBe("•Nothing else is open.");

    move([filter({ ring: "waiting", status: "Question" }), upgrade]);
    expect(rows()[0]?.textContent).toContain("Question: #4211 Date filter");
    move([upgrade]);
    expect(rows()[0]?.textContent).toContain("•#4211 Date filter is reading.");
    expect(screen.queryByRole("button", { name: "#4211 Date filter" })).toBeNull();
  });

  it("don't follow a session that has the same id as before the restart but another name for links", () => {
    chat([you("u", "How is it?", turn(NOW)), claude("a", text("- [Old one](session:1) is done."))]);
    expect(screen.queryByRole("button", { name: "Old one" })).toBeNull();
    expect(rows()[0]?.textContent).toBe("•Old one is done.");
  });
});

describe("a coordinator between two turns", () => {
  it("is asleep since its turn ended, and says what woke it last under the turn", () => {
    chat([woken(0), claude("a", text("Fine."))]);
    expect(state()).toBe(`Asleepsince ${time(WOKEN)}, until something happens`);
    expect(screen.getByText(`Last woken ${time(WOKEN)}, when #4220 ended a turn.`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("says nothing of a wake it never had", () => {
    chat([you("u", "Hi", turn(NOW)), claude("a", text("Hello."))]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByText(/^Last woken/)).toBeNull();
  });

  it("isn't asleep, and has nothing under its turn, while it works", () => {
    chat([woken(0, { startedAt: NOW }), claude("a", text("Looking."))], { busy: true, waiting: [asks("1")] });
    expect(screen.queryByText("Asleep")).toBeNull();
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("isn't asleep once its process has stopped, since nothing wakes it then", () => {
    chat([woken(0), claude("a", text("Fine."))], {
      self: { state: "stopped", stoppedAt: NOW, exitCode: 137, error: "Killed" },
    });
    expect(state()).toMatch(/^Done/);
    expect(screen.queryByText("Asleep")).toBeNull();
  });

  it("says that you stopped it, not that it sleeps", () => {
    chat([you("u", "Hi", { startedAt: NOW, endedAt: NOW, end: "stopped" }), claude("a", text("He"))]);
    expect(screen.queryByText("Asleep")).toBeNull();
  });

  it("offers Needs you in place of that while a card of its own sessions waits, the oldest first", () => {
    const { onNeedsYou, wait } = chat([woken(0), claude("a", text("Fine."))], { waiting: [asks("other")] });
    expect(state()).toContain("Asleep");
    wait([asks("2", NOW - MINUTE), asks("1"), asks("other")]);
    expect(state()).toBe("Waiting for you2 min, on #4211's card and 1 more");
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Answer in Needs you/ }));
    expect(onNeedsYou).toHaveBeenCalledOnce();
    wait([]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("says that a screen waits, not a card", () => {
    const screenCard: Waiting["card"] = { ...{ id: "s", kind: "screen", screen: "s", title: "Dates" } } as never;
    chat([woken(0), claude("a", text("Fine."))], { waiting: [{ ...asks("1"), card: screenCard }] });
    expect(state()).toContain("on #4211's screen");
  });
});

describe("a coordinator that stopped", () => {
  const ERROR = "API Error: 529 overloaded_error";
  const broke: TurnInfo = { startedAt: WOKEN, endedAt: NOW, end: "error", error: ERROR, tries: 3 };
  const failed = { error: ERROR, stoppedAt: NOW };
  const band = () => document.querySelector(".kd-ended-error");
  const words = () => [...(band()?.querySelectorAll("h4, p") ?? [])].map((el) => el.textContent);

  it("says why, what goes on without it, and starts again by its button and R", () => {
    const { startAgain } = chat([woken(0, broke), claude("a", text(ERROR))], { self: failed });
    expect(words()).toEqual([
      "The coordinator stopped. The request failed three times.",
      ERROR,
      "Your two sessions keep running, and nothing is watching them. Cards still reach Needs you. Nothing is decided without you while it is stopped.",
    ]);
    expect(state()).toBe(`Ended with an error${time(NOW)}`);
    expect(screen.getAllByText(ERROR)).toHaveLength(1);
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(within(band() as HTMLElement).getByRole("button", { name: /^Start it again/ }));
    fireEvent.keyDown(window, { key: "r" });
    expect(startAgain.mock.calls.map(([id]) => id)).toEqual(["co", "co"]);
    // In the message box R is a letter.
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "r" });
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    expect(startAgain).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1, "Your session keeps running, and nothing is watching it. Cards still reach Needs you. "],
    [0, ""],
  ])("counts the sessions that go on: %i", (count, first) => {
    const stopped = snap("2", { startedBy: "co", state: "stopped", stoppedAt: NOW }, { status: "Stopped" });
    const sessions = [...(count > 0 ? [filter()] : []), stopped];
    chat([woken(0, broke), claude("a", text(ERROR))], { self: failed, sessions });
    expect(words()[2]).toBe(`${first}Nothing is decided without you while it is stopped.`);
  });

  it("says that its process ended, after a turn that was done, and still leads to a card that waits", () => {
    const self = { state: "stopped" as const, stoppedAt: NOW, exitCode: 137, error: "Killed" };
    chat([woken(0), claude("a", text("Fine."))], { self, waiting: [asks("1")] });
    expect(words().slice(0, 2)).toEqual(["The coordinator stopped. Its process ended.", "Killed"]);
    expect(state()).toMatch(/^Done/);
    expect(screen.getByRole("button", { name: /Answer in Needs you/ })).toBeTruthy();
  });

  it("says that Claude rejected its token, which its turn has no error for, not that its process ended", () => {
    const refused = "OAuth token has expired";
    const self = { error: refused, stoppedAt: NOW };
    chat([woken(0, { startedAt: WOKEN, endedAt: NOW, end: "error" }), claude("a", text("Fine."))], { self });
    expect(words().slice(0, 2)).toEqual(["The coordinator stopped. Claude rejected its token.", refused]);
  });
});

describe("a coordinator whose session stopped", () => {
  const stopped = (id: string, stoppedAt: number, title: string) =>
    snap(
      id,
      { startedBy: "co", title, state: "stopped", stoppedAt, error: "Killed", exitCode: 137 },
      { status: "Stopped" },
    );
  const both = [stopped("2", NOW, "#4220 Dependency upgrade"), stopped("1", NOW - MINUTE, "#4215 Report export")];

  it("waits for you to start the first that stopped, by its button and R, or to open it, by its button and ↵", () => {
    const { startAgain, onOpen, move } = chat([woken(0), claude("a", text("Fine."))], { sessions: both });
    expect(state()).toBe("Waiting for youno rule lets me restart a session");
    const start = screen.getByRole("button", { name: /^Start it again/ });
    expect(start.getAttribute("data-variant")).toBe("primary");
    fireEvent.click(start);
    fireEvent.keyDown(window, { key: "R" });
    expect(startAgain.mock.calls.map(([id]) => id)).toEqual(["1", "1"]);
    const open = screen.getByRole("button", { name: /^Open #4215/ });
    fireEvent.click(open);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpen.mock.calls).toEqual([["1"], ["1"]]);
    // On a button ↵ presses that button, and nothing else.
    fireEvent.keyDown(start, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledTimes(2);
    move([filter(), upgrade]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByRole("button", { name: /^Start it again/ })).toBeNull();
  });

  it("puts a card that waits first", () => {
    chat([woken(0), claude("a", text("Fine."))], {
      ...{ sessions: [filter(), stopped("2", NOW, "#4215 Report export")], waiting: [asks("1")] },
    });
    expect(state()).toContain("on #4211's card");
    const variants = ["Answer in Needs you", "Start it again", "Open #4215"].map((name) =>
      screen.getByRole("button", { name: new RegExp(`^${name}`) }).getAttribute("data-variant"),
    );
    expect(variants).toEqual(["primary", "secondary", "secondary"]);
  });

  it("says why it couldn't be started", async () => {
    const { startAgain, move } = chat([woken(0), claude("a", text("Fine."))], { sessions: both });
    startAgain.mockRejectedValueOnce(new Error("Session 1 is still starting"));
    fireEvent.keyDown(window, { key: "r" });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start it again: Session 1 is still starting");
    // You started it in its own view.
    move([upgrade, snap("1", { startedBy: "co", title: "#4215 Report export" })]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the turn whose sessions you started", () => {
  const start = (sessions: object[], output: string): MessagePart[] => [
    text("Three sessions, each in a worktree of its own. Nothing has started."),
    {
      ...{ type: "tool-call", id: "s", name: "mcp__moonvane-coordinator__start_sessions", arguments: "" },
      ...{ input: { sessions }, state: "input-complete" },
    },
    { type: "tool-result", toolCallId: "s", content: output, state: "complete" },
    text("They run."),
  ];
  const fold = () => within(folds()[0] as HTMLElement);

  it("folds to what it proposed, and when you started them", () => {
    const output = JSON.stringify({ startedAt: WOKEN, sessions: [] });
    chat([you("u", "Do both", turn(NOW)), claude("a", ...start([{}, {}, {}], output)), you("n", "Next")]);
    expect(fold().getByText("Three sessions, each in a worktree of its own.")).toBeTruthy();
    expect(fold().getByText(`You started them at ${time(WOKEN)}`)).toBeTruthy();
  });

  it("folds to its answer when one of them didn't start", () => {
    const sessions = [{ name: "#4211" }, { name: "#4220", error: "The session ended before it was ready." }];
    // As a stored conversation can have it: JSON in JSON.
    const output = JSON.stringify([{ type: "text", text: JSON.stringify({ startedAt: WOKEN, sessions }) }]);
    chat([you("u", "Do both", turn(NOW)), claude("a", ...start([{}, {}], output)), you("n", "Next")]);
    expect(fold().getByText("They run.")).toBeTruthy();
    expect(fold().queryByText(/^You started/)).toBeNull();
  });

  it("leaves the time out where a stored conversation doesn't have it, and says it of one session", () => {
    chat([you("u", "Do it", turn(NOW)), claude("a", ...start([{}], "")), you("n", "Next")]);
    expect(fold().getByText("You started it")).toBeTruthy();
  });
});

it("doesn't show the looks at its sessions as steps, but one that failed", () => {
  const look = (id: string, state: "complete" | "error"): MessagePart[] => [
    {
      ...{ type: "tool-call", id, name: "mcp__moonvane-coordinator__list_sessions", arguments: "{}" },
      state: "input-complete",
    },
    { type: "tool-result", toolCallId: id, content: "[]", state },
  ];
  chat([you("u", "How is it?", turn(NOW)), claude("a", ...look("l", "complete"), text("Fine."))]);
  expect(screen.queryByRole("button", { name: /step/ })).toBeNull();
  cleanup();
  chat([you("u", "How is it?", turn(NOW)), claude("a", ...look("l", "error"), text("Fine."))]);
  expect(screen.getByRole("button", { name: /step/ })).toBeTruthy();
});
