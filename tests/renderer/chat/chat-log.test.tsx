// @vitest-environment jsdom
import {
  BASH_FLAG,
  COMPACT_FLAG,
  NOTICE_FLAG,
  REMOVED_FLAG,
  SAID_FLAG,
  STEERED_FLAG,
  STOPPED_WAITING,
  type SubagentInfo,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AgentsContext } from "../../../src/renderer/chat/agents.js";
import { ChatLog, phaseOf } from "../../../src/renderer/chat/ChatLog.js";
import { InViewContext } from "../../../src/renderer/chat/session-in-view.js";
import { elapsed } from "../../../src/renderer/chat/turn.js";
import * as receiptMod from "../../../src/renderer/chat/turn-steps.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { NOTES } from "../../../src/shared/copied.js";
import type { FileSince, FilesSince } from "../../../src/shared/rewind-files.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "Date"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const said = (content: string): MessagePart => ({ type: "text", content });
const claude = (id: string, parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const you = (id: string, content: string): UIMessage => ({ id, role: "user", parts: [said(content)] });
const bash: MessagePart = { type: "tool-call", id: "b", name: "Bash", arguments: "{}", state: "input-complete" };

function log(props: Partial<Parameters<typeof ChatLog>[0]> = {}) {
  const handlers = { onStop: vi.fn(), onRewind: vi.fn() };
  const view = render(
    <ChatLog
      messages={[]}
      busy={false}
      working={false}
      sent={0}
      onMissed={() => undefined}
      waiting={null}
      cards={null}
      {...handlers}
      {...props}
    />,
  );
  return { ...view, ...handlers };
}

const withoutActions = (side: Element) => {
  const copy = side.cloneNode(true) as Element;
  for (const actions of copy.querySelectorAll(".kd-mine-actions")) actions.remove();
  return copy.textContent;
};
/** Opens every older turn. */
const openAll = () => {
  for (const row of screen.queryAllByRole("button", { expanded: false })) {
    if (row.classList.contains("kd-fold")) fireEvent.click(row);
  }
};
/** Each row's two sides as text, without Rewind and Copy: yours, then Claude's. */
const rows = () => [...document.querySelectorAll(".kd-turn")].map((row) => [...row.children].map(withoutActions));

it.each([
  ["quit", "In the build you left. It moves here when the turn ends."],
  ["crash", "Went on while MoonVane was closed. The session restarts when the turn ends."],
] as const)("says under Working that the session went on through a %s, until the turn ends", (wentOn, at) => {
  const props = { messages: [you("u", "Go")], wentOn };
  log({ ...props, busy: true, working: true });
  expect(screen.getByText("Working").parentElement?.textContent).toContain(at);
  cleanup();
  log(props);
  expect(screen.queryByText(at)).toBeNull();
});

describe("phaseOf", () => {
  it("says what Claude is doing from the newest part", () => {
    expect(phaseOf([you("u", "Go")], new Map(), 0)).toBe("Starting");
    expect(phaseOf([claude("a", [bash])], new Map(), 0)).toBe("Running Bash");
    expect(phaseOf([claude("a", [bash])], new Map([["b", "done"]]), 0)).toBe("Thinking");
    const described: MessagePart = { ...bash, input: { command: "npm test", description: "Running the tests" } };
    expect(phaseOf([claude("a", [described])], new Map(), 0)).toBe("Running the tests");
    expect(phaseOf([claude("a", [said("Hi")])], new Map(), 0)).toBe("Writing");
    expect(phaseOf([claude("a", [said("Hi")])], new Map(), 3000)).toBe("Finishing up");
  });

  it("goes on with what Claude does when you send a message into the running turn", () => {
    const steered = { ...you("s", "also this"), metadata: { [STEERED_FLAG]: true } };
    expect(phaseOf([claude("a", [bash]), steered], new Map(), 0)).toBe("Running Bash");
    const notice: UIMessage = { id: "n", role: "system", parts: [said("Couldn't compact")] };
    expect(phaseOf([claude("a", [bash]), notice], new Map(), 0)).toBe("Running Bash");
  });

  it("names the call still running when one beside it is done", () => {
    const read: MessagePart = { ...bash, id: "r", name: "Read" };
    const readDone: MessagePart = { type: "tool-result", toolCallId: "r", content: "ok", state: "complete" };
    const results = new Map([["r", "done" as const]]);
    expect(phaseOf([claude("a", [read, bash, readDone])], results, 0)).toBe("Running Bash");
  });

  it("writes elapsed time as seconds, then minutes and seconds", () => {
    expect(elapsed(42)).toBe("42s");
    expect(elapsed(187)).toBe("3m 07s");
  });
});

describe("ChatLog", () => {
  it("puts a finished turn's result on top of Claude's side, once", () => {
    const asked = { ...you("u", "Fix it"), metadata: { mvTurn: { startedAt: 1, endedAt: 2, end: "done" } } };
    const { container } = log({ messages: [asked, claude("a", [said("Looking."), bash, said("Fixed it.\n\nMore.")])] });
    expect(screen.getAllByText("Fixed it.")).toHaveLength(1);
    const title = screen.getByRole("heading", { name: "Fixed it." });
    expect(container.querySelector(".kd-turn-claude > .kd-sr-only")?.nextElementSibling?.contains(title)).toBe(true);
  });

  it("has a row per turn: your words on your side, what Claude did on its own, and the cards after them", () => {
    const notice: UIMessage = { id: "n", role: "system", parts: [said("Stopped.")], metadata: { vcNotice: true } };
    log({
      messages: [you("u", "Go"), claude("a", [said("Done")]), notice, you("u2", "More"), claude("a2", [said("Ok")])],
      cards: <div className="card">A question</div>,
      onRewind: undefined,
    });
    openAll();
    expect(rows()).toEqual([
      ["YouGo", "ClaudeDonePreviewStopped."],
      ["YouMore", "ClaudeOkPreview"],
      ["", "A question"],
    ]);
  });

  it("puts a message sent into the running turn on your side of that turn", () => {
    const steered = { ...you("s", "Also this"), metadata: { [STEERED_FLAG]: true } };
    log({ messages: [you("u", "Go"), claude("a", [said("Hm")]), steered, claude("a2", [said("Both")])] });
    expect(rows()[0]).toEqual(["YouGoAlso this", "ClaudeHmBothPreview"]);
  });

  it("heads a message that isn't yours with who wrote it, off your colour, and what you add to its turn with You", () => {
    const brief = { ...you("u", "Fix it"), metadata: { [SAID_FLAG]: { who: "coordinator", label: "brief" } } };
    const steered = { ...you("s", "Use UTC"), metadata: { [STEERED_FLAG]: true } };
    const side = () => document.querySelector(".kd-turn-mine");
    const headings = () => [...(side()?.querySelectorAll("h3") ?? [])].map((h) => h.textContent);
    log({ messages: [brief, claude("a", [said("Hm")])] });
    expect(headings()).toEqual(["Coordinator · brief"]);
    expect(side()?.getAttribute("data-said")).toBe("coordinator");
    cleanup();
    log({ messages: [brief, claude("a", [said("Hm")]), steered] });
    expect(rows()[0]?.[0]).toBe("Coordinator · briefFix itYouUse UTC");
    expect(headings()).toEqual(["Coordinator · brief", "You"]);
    cleanup();
    log({ messages: [you("u", "Go")] });
    expect(side()?.hasAttribute("data-said")).toBe(false);
  });

  it("puts what a ! command printed under it on your side", () => {
    const result = { command: "ls", output: "a.txt", exitCode: 0, timedOut: false };
    const printed: UIMessage = { id: "b", role: "system", parts: [said("a.txt")], metadata: { [BASH_FLAG]: result } };
    log({ messages: [you("u", "! ls"), printed] });
    expect(rows()[0]).toEqual(["You! lsa.txt", ""]);
    cleanup();
    // A trimmed log can start with the output alone.
    log({ messages: [printed] });
    expect(rows()[0]).toEqual(["Youa.txt", ""]);
  });

  it("folds your message to its first paragraph, and opens the rest", () => {
    log({ messages: [you("u", "Fix it.\n\nEverywhere.\n```ts\nvat()\n```\nThanks")], onRewind: undefined });
    expect(rows()[0]?.[0]).toBe("YouFix it.3 more paragraphs");
    fireEvent.click(screen.getByRole("button", { name: "3 more paragraphs" }));
    expect(rows()[0]?.[0]).toMatch(/Everywhere\..*vat\(\).*Thanks.*Show less$/s);
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByText(/Everywhere/)).toBeNull();
  });

  it("keeps what is typed in a card when a new turn starts", () => {
    const cards = <input aria-label="Other" />;
    const props = {
      busy: false,
      working: false,
      sent: 0,
      onMissed: () => undefined,
      waiting: null,
      cards,
      onRewind: undefined,
    };
    const fns = { onStop: vi.fn() };
    const { rerender } = log({ ...props, messages: [you("u", "Go")] });
    fireEvent.change(screen.getByLabelText("Other"), { target: { value: "half" } });
    rerender(<ChatLog {...props} {...fns} messages={[you("u", "Go"), you("u2", "More")]} />);
    expect((screen.getByLabelText("Other") as HTMLInputElement).value).toBe("half");
  });

  it("rewinds to a user message, and offers no Rewind when it can't", () => {
    const first = you("u", "Go");
    const { onRewind, unmount } = log({ messages: [first] });
    fireEvent.click(screen.getByRole("button", { name: "Rewind to here" }));
    expect(onRewind).toHaveBeenCalledWith(first);
    unmount();
    log({ messages: [first], onRewind: undefined });
    expect(screen.queryByRole("button", { name: "Rewind to here" })).toBeNull();
  });

  it("shows what Claude is doing and for how long while working, with Stop", () => {
    const { onStop } = log({ messages: [you("u", "Go"), claude("a", [bash])], busy: true, working: true });
    expect(screen.getByRole("status").textContent).toBe("Running Bash");
    expect(screen.getByRole("status").closest(".kd-turn-claude")).toBeTruthy();
    expect(rows()[0]?.[0]).toMatch(/^YouGo.*WorkingStop/);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByText("3s")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Stop/ }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("counts from the turn's own start, so a window opened later shows the same time", () => {
    const started = { ...you("u", "Go"), metadata: { [TURN_FLAG]: { startedAt: Date.now() - 252_000 } } };
    log({ messages: [started], busy: true, working: true });
    expect(screen.getByText("4m 12s")).toBeTruthy();
  });

  it("says under your words how a finished turn ended", () => {
    const now = Date.now();
    const asked = {
      ...you("u", "Go"),
      metadata: { [TURN_FLAG]: { startedAt: now - 60_000, endedAt: now, end: "stopped" } },
    };
    log({ messages: [asked, claude("a", [said("Half")]), you("u2", "Next")], onRewind: undefined });
    openAll();
    expect(rows()[0]?.[0]).toMatch(/^YouGoYou stopped it.*, after 1 min$/);
    expect(rows()[1]?.[0]).toBe("YouNext");
  });

  describe("a turn that ended early", () => {
    const OVERLOADED = "API Error: 529 overloaded_error";
    const edit: MessagePart = { ...bash, id: "e", name: "Edit", input: { file_path: "src/vat.ts" } };
    const answered = (toolCallId: string, content = "", state: "complete" | "error" = "complete"): MessagePart => ({
      type: "tool-result",
      toolCallId,
      content,
      state,
    });
    const asked = (end: "error" | "stopped", error?: string, more: Partial<TurnInfo> = {}): UIMessage => ({
      ...you("u", "Fix it"),
      metadata: {
        [TURN_FLAG]: { startedAt: 1, endedAt: 60_001, end, ...(error === undefined ? {} : { error }), ...more },
      },
    });
    const ended = (turn: UIMessage, ...parts: MessagePart[]) => log({ messages: [turn, claude("a", parts)] });
    const band = () => document.querySelector(".kd-ended-error");
    const LEFT = /Your files are as Claude left them/;

    it("says what went wrong in a band, once, with what to do, and rewinds from it", () => {
      const turn = asked("error", OVERLOADED);
      const { onRewind, container } = ended(turn, edit, answered("e"), said("Half of it."), said(OVERLOADED));
      expect(screen.getByRole("heading", { name: "Claude stopped halfway. The API was overloaded." })).toBeTruthy();
      expect(screen.getAllByText(OVERLOADED)).toHaveLength(1);
      expect(container.querySelector(".kd-reply")?.textContent).toBe("Half of it.");
      expect(band()?.textContent).toContain(
        "Your files are as Claude left them. Send a message to carry on, or rewind and ask again.",
      );
      expect(rows()[0]?.[0]).toMatch(/Ended with an error.*, after 1 min$/);
      fireEvent.click(within(band() as HTMLElement).getByRole("button", { name: "Rewind to here" }));
      expect(onRewind).toHaveBeenCalledExactlyOnceWith(turn);
    });

    it("says Claude didn't answer when the error came first, and shows an error it doesn't know as it is", () => {
      ended(asked("error", "Something new"), said("Something new"));
      expect(band()?.querySelector("h4")?.textContent?.trim()).toBe("Claude didn't answer.");
      expect(screen.getAllByText("Something new")).toHaveLength(1);
      expect(band()?.textContent).not.toMatch(LEFT);
    });

    it.each<[string, MessagePart[]]>([
      ["it changed none", [bash, answered("b")]],
      ["a command was cut", [edit, answered("e"), bash, answered("b", '{"status":"interrupted"}')]],
      ["a subagent may still run", [edit, answered("e"), { ...bash, name: "Agent" }, answered("b")]],
      [
        "a command runs in the background",
        [edit, answered("e"), { ...bash, input: { run_in_background: true } }, answered("b")],
      ],
      [
        "another tool runs in the background",
        [edit, answered("e"), { ...bash, name: "PowerShell", input: { run_in_background: true } }, answered("b")],
      ],
      ...[
        "hi\nCommand did not complete within its 2s timeout and was moved to the background (ID: b1).",
        "Command was manually backgrounded by user with ID: b1.",
        "Monitor started (task b1, expires in 20s unless the source ends first).",
      ].map((output): [string, MessagePart[]] => [
        `a call answered "${output}"`,
        [edit, answered("e"), bash, answered("b", output)],
      ]),
    ])("doesn't say the files are as Claude left them when %s", (_why, parts) => {
      ended(asked("error", OVERLOADED), ...parts);
      expect(band()?.textContent).toContain("Send a message to carry on");
      expect(band()?.textContent).not.toMatch(LEFT);
    });

    it("doesn't say the files are as Claude left them in a conversation resumed later", () => {
      ended(asked("error", OVERLOADED, { stored: true }), edit, answered("e"));
      expect(band()?.textContent).toContain("Send a message to carry on");
      expect(band()?.textContent).not.toMatch(LEFT);
    });

    it.each([
      ["You're out of extra usage · resets 3pm", "Your usage is used up.", "limit resets or more usage has been added"],
      [
        "You're out of usage credits. Run /usage-credits to keep using",
        "Your usage is used up.",
        "more usage has been",
      ],
      ["Your org is out of usage · contact your admin", "There are no funds left", "once funds have been added"],
      ["Credit balance is too low", "There are no funds left", "once funds have been added"],
    ])("says what to do about: %s", (error, what, carryOn) => {
      ended(asked("error", error), said(error));
      expect(band()?.querySelector("h4")?.textContent).toContain(what);
      expect(band()?.textContent).toContain(carryOn);
    });

    it("keeps to what happened and Rewind once you have sent something after it", () => {
      const parts = [edit, answered("e")];
      log({ messages: [asked("error", OVERLOADED), claude("a", parts), you("u2", "Go on")] });
      openAll();
      expect(band()?.textContent).toBe(`Claude stopped halfway. The API was overloaded.${OVERLOADED}Rewind to here`);
    });

    it("offers neither a message nor Rewind where the session takes none", () => {
      log({ messages: [asked("error", OVERLOADED), claude("a", [edit, answered("e")])], onRewind: undefined });
      expect(band()?.textContent).toMatch(/Your files are as Claude left them\.$/);
    });

    it("leaves an error of the session itself to its notice", () => {
      ended(asked("error"), said("Half"));
      expect(band()).toBeNull();
      expect(rows()[0]?.[0]).toContain("Ended with an error");
    });

    it("says a call the error cut is not finished", () => {
      ended(asked("error", OVERLOADED), bash, answered("b", '{"status":"interrupted"}'));
      expect(document.querySelector(".kd-receipt-row")?.textContent).toMatch(/not finished$/);
    });

    it("says a stop came before an answer, keeps what was cut, and rewinds from your words", () => {
      const turn = asked("stopped");
      const { onRewind } = ended(turn, said("I'll move it to"));
      expect(rows()[0]?.[1]).toBe("ClaudeStopped before an answerI'll move it to");
      expect(rows()[0]?.[0]).toMatch(/You stopped it/);
      fireEvent.click(screen.getByRole("button", { name: "Rewind to here" }));
      expect(onRewind).toHaveBeenCalledExactlyOnceWith(turn);
      cleanup();
      log({ messages: [turn] });
      expect(rows()[0]?.[1]).toBe("ClaudeStopped before an answer");
    });

    it("leaves the title out when the stop cut an answer after its first paragraph", () => {
      ended(asked("stopped"), said("The total is right now.\n\nThe lines add"));
      expect(screen.queryByText("Stopped before an answer")).toBeNull();
      expect(screen.getByText("The lines add")).toBeTruthy();
    });

    it("leaves the title out when the stop came after a whole answer", () => {
      ended(asked("stopped", undefined, { answered: true }), said("The total is right now."));
      expect(screen.queryByText("Stopped before an answer")).toBeNull();
      expect(rows()[0]?.[0]).toMatch(/You stopped it/);
    });

    it("says a command failed when it only printed what Claude Code says about a stop", () => {
      const printed =
        "Exit code 1\nexpected: [Request interrupted by user]\nSTOP what you are doing and wait for the user";
      ended(asked("stopped"), bash, answered("b", printed, "error"));
      expect(document.querySelector(".kd-receipt-row")?.textContent).toMatch(/exit code 1$/);
    });

    it.each([
      ['{"status":"interrupted"}', "complete"],
      ["Exit code 137\n[Request interrupted by user for tool use]", "error"],
      ["half\n<error>Command was aborted before completion</error>", "error"],
      [
        "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.",
        "error",
      ],
      [STOPPED_WAITING, "error"],
    ] as const)("says a command the stop cut was stopped, answered with %s", (content, state) => {
      ended(asked("stopped"), bash, answered("b", content, state));
      expect(screen.getByText("Stopped before an answer")).toBeTruthy();
      expect(document.querySelector(".kd-receipt-row")?.textContent).toMatch(/stopped$/);
    });
  });

  it("stops saying it works while a card waits on the user", () => {
    log({ messages: [you("u", "Go")], busy: true, working: false });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps a turn's calls running when a surface reply adds a turn after it", () => {
    const u1 = { ...you("u1", "Go"), metadata: { [TURN_FLAG]: { startedAt: 1 } } };
    log({ messages: [u1, claude("a1", [bash]), you("u2", 'reply "cart" {}')], busy: true, working: true });
    expect(screen.getByText("Running 1 command")).toBeTruthy();
    expect(screen.queryByText("stopped")).toBeNull();
  });

  it("skips re-rendering earlier completed ClaudeTurns while the newest message streams", () => {
    const u1 = you("u1", "First");
    const a1 = claude("a1", [said("First reply")]);
    const u2 = you("u2", "Second");
    const spy = vi.spyOn(receiptMod, "turnParts");
    const { rerender } = log({
      messages: [u1, a1, u2, claude("a2", [said("Part 1")])],
      busy: true,
      working: true,
      onRewind: undefined,
    });
    expect(spy.mock.calls.filter(([[m]]) => m?.id === "a1")).toHaveLength(1);
    spy.mockClear();
    rerender(
      <ChatLog
        messages={[u1, a1, u2, claude("a2", [said("Part 1 + Part 2")])]}
        busy
        working
        sent={0}
        onMissed={() => undefined}
        waiting={null}
        cards={null}
        onStop={vi.fn()}
        onRewind={undefined}
      />,
    );
    expect(spy.mock.calls.filter(([[m]]) => m?.id === "a1")).toHaveLength(0);
    expect(spy.mock.calls.filter(([[m]]) => m?.id === "a2")).toHaveLength(1);
    spy.mockRestore();
  });
});

describe("your message's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const mine = (text: string) => screen.getByText(text).closest(".kd-msg-user") as HTMLElement;
  const stubClipboard = (writeText: (text: string) => Promise<void>) =>
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  afterEach(() => vi.unstubAllGlobals());

  it("rewinds to the message it is on, outlining it, and offers no Rewind when the log can't", () => {
    const first = you("u1", "Go");
    const { onRewind, unmount } = log({ messages: [first, you("u2", "Then stop")] });
    openAll();
    rightClick(mine("Go"));
    expect(screen.getByRole("menu", { name: "Your message" })).toBeTruthy();
    expect(mine("Go").hasAttribute("data-open")).toBe(true);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Rewind to here", "Copy"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rewind to here" }));
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(first);
    unmount();
    log({ messages: [first], onRewind: undefined });
    rightClick(mine("Go"));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Copy"]);
  });

  it("copies the message's text and says Copied, then says why when the copy fails", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    log({ messages: [you("u", "Go on")] });
    rightClick(mine("Go on"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect((await screen.findByRole("status")).textContent).toBe("Copied your message");
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Go on");
    stubClipboard(() => Promise.reject(new Error("denied")));
    rightClick(mine("Go on"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't copy your message: denied");
  });

  it("leaves a right-click on one of its code blocks to the code block's own menu", () => {
    log({ messages: [you("u", "Run\n```sh\nls\n```")] });
    fireEvent.click(screen.getByRole("button", { name: "1 more paragraph" }));
    rightClick(document.querySelector(".kd-code-body") as Element);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(screen.getByRole("menu", { name: "sh" })).toBeTruthy();
  });
});

describe("older turns", () => {
  const at = (h: number, m: number) => new Date(2026, 11, 22, h, m).getTime();
  const asked = (id: string, content: string, info?: Partial<TurnInfo>): UIMessage => ({
    ...you(id, content),
    ...(info ? { metadata: { [TURN_FLAG]: { startedAt: at(9, 12), endedAt: at(9, 15), end: "done", ...info } } } : {}),
  });
  const read = (id: string): MessagePart[] => [
    { ...bash, id, name: "Read", input: { file_path: "src/vat.ts" } },
    { type: "tool-result", toolCallId: id, content: "", state: "complete" },
  ];
  const edit = (id: string, path: string, state: "complete" | "error" = "complete"): MessagePart[] => [
    { ...bash, id, name: "Edit", input: { file_path: path } },
    { type: "tool-result", toolCallId: id, content: "", state },
  ];
  const first = asked("u1", "Why is it off?\n\nOn some orders.", {});
  const answer = claude("a1", [...read("r"), said("VAT is rounded in `vat.ts`.\n\nOn every line.")]);
  const second = asked("u2", "Fix it", {});
  const answer2 = claude("a2", [said("Fixed now.\n\nThe lines add up.")]);
  const folds = () => [...document.querySelectorAll<HTMLElement>(".kd-fold")];
  const names = () => folds().map((f) => f.textContent?.replace(/\s[AP]M/, "").trim());

  /** Where the turns lie in a log 600px tall, whose place and height a test sets; `resize` and `grow` are its observers' word. */
  function layout(tops: Record<string, [number, number]>) {
    const box = { top: 0, scrollHeight: 2000, clientHeight: 600 };
    const resizes = new Set<() => void>();
    const grows = new Set<() => void>();
    const landings: string[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private fn: () => void) {}
        observe = (el: Element) => {
          if (el.classList.contains("kd-chat")) resizes.add(this.fn);
          if (el.classList.contains("kd-turn")) grows.add(this.fn);
        };
        disconnect = () => {
          resizes.delete(this.fn);
          grows.delete(this.fn);
        };
      },
    );
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => box.clientHeight);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => box.scrollHeight);
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => box.top);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const id = this instanceof HTMLElement ? this.dataset.turn : undefined;
      const [top, bottom] = (id !== undefined && tops[id]) || [0, 600];
      return new DOMRect(0, top, 100, bottom - top);
    });
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: HTMLElement) {
      landings.push(this.dataset.turn ?? "end");
      if (!this.dataset.turn) box.top = box.scrollHeight - box.clientHeight;
    });
    const scrollTo = (top: number) => {
      box.top = top;
      fireEvent.scroll(document.querySelector(".kd-chat") as Element);
    };
    const resize = (height: number) => {
      box.clientHeight = height;
      act(() => {
        for (const fn of resizes) fn();
      });
    };
    const grow = () => {
      box.scrollHeight += 100;
      act(() => {
        for (const fn of grows) fn();
      });
    };
    return { scrollTo, resize, grow, landings, tops };
  }
  beforeEach(() => vi.setSystemTime(at(10, 0)));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const base = {
    busy: false,
    working: false,
    sent: 0,
    onMissed: () => undefined,
    waiting: null,
    cards: null,
    onStop: vi.fn(),
    onRewind: undefined,
  };
  /** The log, drawn again with what changes. */
  function chat(props: Partial<Parameters<typeof ChatLog>[0]>) {
    const view = render(<ChatLog messages={[]} {...base} {...props} />);
    return (next: Partial<Parameters<typeof ChatLog>[0]>) =>
      view.rerender(<ChatLog messages={[]} {...base} {...props} {...next} />);
  }

  it("fold to one row as you send the next message: your words, what came of them, the facts and when", () => {
    const again = chat({ messages: [first, answer] });
    expect(folds()).toEqual([]);
    expect(screen.getByText("On every line.")).toBeTruthy();
    again({ messages: [first, answer, you("u2", "Fix it")], sent: 1 });
    expect(names()).toEqual(["Why is it off? VAT is rounded in vat.ts. 1 step, 3 min. 09:15"]);
    expect(folds()[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("On every line.")).toBeNull();
    expect(screen.getByText("Fix it")).toBeTruthy();
  });

  it.each<[string, UIMessage[], string]>([
    [
      "a reply too long for a result line",
      [asked("u", "Go", {}), claude("a", [said(`${"The rates moved ".repeat(8)}again.\n\nMore.`)])],
      `Go. ${"The rates moved ".repeat(8)}again. 3 min. 09:15`,
    ],
    [
      "files changed, once each, without the edits that failed",
      [
        asked("u", "Go", {}),
        claude("a", [...edit("1", "a.ts"), ...edit("2", "a.ts"), ...edit("3", "b.ts"), ...edit("4", "c.ts", "error")]),
      ],
      "Go. Done. 4 steps, 3 min, 2 files changed. 09:15",
    ],
    [
      "a stop",
      [asked("u", "Go", { end: "stopped" }), claude("a", [...read("r")])],
      "Go. Stopped before an answer. 1 step, 3 min. 09:15",
    ],
    [
      "an error",
      [asked("u", "Go", { end: "error", error: "529" }), claude("a", [said("529")])],
      "Go. Claude didn't answer. The API was overloaded. 3 min. 09:15",
    ],
    [
      "a turn from the day before",
      [asked("u", "Go", { startedAt: at(9, 0) - 864e5, endedAt: at(9, 1) - 864e5 }), claude("a", [said("Ok")])],
      "Go. Ok. 1 min. 09:01 yesterday",
    ],
    ["a turn whose times aren't known", [you("u", "Go"), claude("a", [said("Went.")])], "Go. Went."],
    [
      "a ! command that failed",
      [
        you("u", "! ls"),
        {
          id: "o",
          role: "system",
          parts: [],
          metadata: { [BASH_FLAG]: { command: "ls", output: "", exitCode: 1, timedOut: false } },
        },
      ],
      "! ls. Your command failed. exit code 1.",
    ],
    [
      "what Claude did by itself after a ! command",
      [
        asked("u", "! ls", {}),
        {
          id: "o",
          role: "system",
          parts: [],
          metadata: { [BASH_FLAG]: { command: "ls", output: "", exitCode: 1, timedOut: false } },
        },
        claude("a", [...read("r"), said("The folder is gone.")]),
      ],
      "! ls. The folder is gone. 1 step, 3 min. 09:15",
    ],
    ["a ! command of a reopened session", [you("u", "! ls")], "! ls. You ran a command."],
    [
      "the coordinator's notes",
      [{ ...you("u", "Notes.\n\n- One"), metadata: { [SAID_FLAG]: { who: "moonvane", label: "notes" } } }],
      "MoonVane · notes: Notes. For Claude to know, not to answer.",
    ],
    [
      "that someone switched its folder's branch",
      [{ ...you("u", "Your folder is on main."), metadata: { [SAID_FLAG]: { who: "moonvane", label: "branch" } } }],
      "MoonVane · branch: Your folder is on main. For Claude to know, not to answer.",
    ],
    [
      "a reply from a surface",
      [you("u", 'reply "receipt" {\n  note "Ship it"\n}'), claude("a", [said("Shipped")])],
      "Your note on receipt: Ship it. Shipped.",
    ],
    [
      "a message of code alone",
      [you("u", "```ts\nvat()\n```"), claude("a", [said("That rounds.")])],
      "vat(). That rounds.",
    ],
  ])("say %s", (_what, messages, name) => {
    chat({ messages: [...messages, you("next", "Next")] });
    expect(names()).toEqual([name]);
    expect(document.querySelector(".kd-fold-mine")?.hasAttribute("data-command")).toBe(name.startsWith("! "));
  });

  it("name who wrote a message that isn't yours, off your colour, and never read it as a command or a reply", () => {
    const from = (id: string, content: string, who: string, label: string) => [
      { ...you(id, content), metadata: { [SAID_FLAG]: { who, label } } },
      claude(`${id}-a`, [said("Ok")]),
    ];
    chat({
      messages: [
        ...from("u1", "Fix it.\n\nWith a test.", "coordinator", "brief"),
        ...from("u2", "! ls", "coordinator", "brief"),
        ...from("u3", 'reply "receipt" { note "Ship it" }', "moonvane", "note"),
        you("next", "Next"),
      ],
    });
    expect(names()).toEqual([
      "Coordinator · brief: Fix it. Ok.",
      "Coordinator · brief: ! ls. Ok.",
      'MoonVane · note: reply "receipt" { note "Ship it" }. Ok.',
    ]);
    expect(folds().map((row) => row.dataset.said)).toEqual(["coordinator", "coordinator", "moonvane"]);
    expect(document.querySelector(".kd-fold-mine[data-command]")).toBeNull();
  });

  it.each([
    [{ word: "#4211 goes first" }, "Your word: “#4211 goes first”"],
    [{ word: "Go on after a restart", rule: true }, "Standing rule: go on after a restart"],
  ])("say a coordinator decided without you, and show what of yours it was under once open", (under, line) => {
    const by = { who: "coordinator", label: "decided without you", ...under };
    const told = { ...you("u1", "Build on #4211's branch."), metadata: { [SAID_FLAG]: by } };
    chat({ messages: [told, claude("a1", [said("Ok")]), you("next", "Next")] });
    expect(names()).toEqual(["Coordinator · decided without you: Build on #4211's branch. Ok."]);
    expect(screen.queryByText(line)).toBeNull();
    const [row] = folds();
    if (!row) throw new Error("no row");
    fireEvent.click(row);
    expect(screen.getByText(line)).toBeTruthy();
  });

  it("say your own words and not what a note quotes, unless that is all you sent", () => {
    chat({
      messages: [
        you("u1", `Two things.\n\n${NOTES}\n\n> The lines add up.\n\nShow me.`),
        claude("a1", [said("Ok")]),
        you("u2", `${NOTES}\n\n> The lines add up.\n\nShow me.`),
        claude("a2", [said("Ok")]),
        you("u3", `${NOTES}\n\n> The lines add up.`),
        claude("a3", [said("Ok")]),
        you("next", "Next"),
      ],
    });
    expect(names()).toEqual(["Two things. Ok.", "Show me. Ok.", "The lines add up. Ok."]);
  });

  it("open in place from their row, stay open as the chat goes on, and fold again", () => {
    const again = chat({ messages: [first, answer, second, answer2] });
    const [row] = folds();
    if (!row) throw new Error("no row");
    row.focus();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(row);
    expect(screen.getByText("On every line.")).toBeTruthy();
    again({ messages: [first, answer, second, answer2, you("u3", "Next")], sent: 1 });
    expect(screen.getByText("On every line.")).toBeTruthy();
    expect(screen.queryByText("The lines add up.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fold this turn" }));
    expect(screen.queryByText("On every line.")).toBeNull();
  });

  it("stand in full while one of their subagents still runs", () => {
    const agent = { id: "a", toolUseId: "agent", steps: [], startedAt: 0 } as unknown as SubagentInfo;
    const messages = [first, claude("a1", [{ ...bash, id: "agent", name: "Agent" }, said("Asked.\n\nMore.")]), second];
    const within = (status: SubagentInfo["status"]) => (
      <AgentsContext.Provider
        value={{ list: [{ ...agent, status }], asking: new Map(), stop: undefined, open: () => undefined }}
      >
        <ChatLog {...base} messages={messages} />
      </AgentsContext.Provider>
    );
    const { rerender } = render(within("running"));
    expect(screen.getByText("More.")).toBeTruthy();
    expect(folds()).toEqual([]);
    rerender(within("completed"));
    expect(folds()).toHaveLength(1);
  });

  it("don't fold under a reader when a queued message goes in, but do when you send one yourself", () => {
    const { scrollTo, landings } = layout({ u1: [-300, 900], u2: [900, 1000] });
    const sending = { messages: [first, answer, you("u2", "Fix it")] };
    const queued = chat({ messages: [first, answer] });
    scrollTo(300);
    landings.length = 0;
    queued(sending);
    expect(folds()[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(landings).toEqual([]);
    cleanup();
    const own = chat({ messages: [first, answer] });
    scrollTo(300);
    landings.length = 0;
    own({ ...sending, sent: 1 });
    expect(folds()[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(landings).toEqual(["end"]);
  });

  it("fold, and the log goes to your words, when you reply on a surface", () => {
    const { scrollTo, landings } = layout({ u1: [-300, 900] });
    const again = chat({ messages: [first, answer] });
    scrollTo(300);
    landings.length = 0;
    again({ messages: [first, answer, you("u2", 'surface-event "cart" { action "refresh" }')] });
    expect(folds()[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(landings).toEqual(["end"]);
  });

  it("follow what comes at once, and all the rest of a frame in one go, unless you scroll up", async () => {
    const { scrollTo, grow, landings } = layout({ u1: [-300, 900] });
    const frame = () => new Promise(requestAnimationFrame);
    const more = (n: number) => ({ messages: [first, claude("a1", [said("One. ".repeat(n))])] });
    const again = chat({ messages: [first], working: true, busy: true });
    await act(frame);
    landings.length = 0;
    for (const n of [1, 2, 3, 4]) again(more(n));
    expect(landings).toEqual(["end"]);
    await act(frame);
    expect(landings).toEqual(["end", "end"]);
    // The browser tells of the first go's scroll once more stands under it, and you are still at the end.
    fireEvent.keyDown(document.body, { key: "Shift" });
    for (const n of [5, 6]) again(more(n));
    grow();
    scrollTo(1400);
    await act(frame);
    expect(landings).toEqual(["end", "end", "end", "end"]);
    for (const n of [7, 8]) again(more(n));
    scrollTo(300);
    landings.length = 0;
    await act(frame);
    expect(landings).toEqual([]);
  });

  it("stop the log from following when you open one, also in a frame that has more to follow", async () => {
    const { grow, landings } = layout({ u1: [-300, 0], u2: [0, 400] });
    const frame = () => new Promise(requestAnimationFrame);
    const more = (n: number) => ({ messages: [first, answer, second, claude("a2", [said("One. ".repeat(n))])] });
    const again = chat({ ...more(1), working: true, busy: true });
    await act(frame);
    fireEvent.keyDown(document.body, { key: "Shift" });
    for (const n of [2, 3]) again(more(n));
    grow();
    landings.length = 0;
    fireEvent.click(folds()[0] as HTMLElement);
    await act(frame);
    expect(landings).toEqual([]);
  });

  it("aren't missed when the newest one ends in the frame the log follows it in", async () => {
    const onMissed = vi.fn();
    const { tops } = layout({ u1: [-300, 500] });
    const frame = () => new Promise(requestAnimationFrame);
    const again = chat({ messages: [first, answer], working: true, busy: true, onMissed });
    await act(frame);
    again({ messages: [first, answer, you("u2", "Fix it")], working: true, busy: true });
    tops.u2 = [900, 1000];
    again({ messages: [first, answer, second], working: true, busy: true });
    const ended = asked("u2", "Fix it", { end: "error", error: "529" });
    again({ messages: [first, answer, ended], working: false, busy: false });
    await act(frame);
    expect(onMissed).not.toHaveBeenCalledWith(true);
  });

  it("leave the log to go to the message you send when they are out of view", () => {
    const { scrollTo, landings } = layout({ u1: [-900, -100] });
    const again = chat({ messages: [first, answer] });
    scrollTo(300);
    landings.length = 0;
    again({ messages: [first, answer, second], sent: 1 });
    expect(landings).toEqual(["end"]);
  });

  it("leave the log to go to the message you send when a subagent keeps them open", () => {
    const { scrollTo, landings } = layout({ u1: [-300, 900] });
    const agent = {
      id: "a",
      toolUseId: "agent",
      steps: [],
      startedAt: 0,
      status: "running",
    } as unknown as SubagentInfo;
    const running = [first, claude("a1", [{ ...bash, id: "agent", name: "Agent" }])];
    const within = (messages: UIMessage[], sent: number) => (
      <AgentsContext.Provider value={{ list: [agent], asking: new Map(), stop: undefined, open: () => undefined }}>
        <ChatLog {...base} messages={messages} sent={sent} />
      </AgentsContext.Provider>
    );
    const { rerender } = render(within(running, 0));
    scrollTo(300);
    landings.length = 0;
    rerender(within([...running, second], 1));
    expect(folds()).toEqual([]);
    expect(landings).toEqual(["end"]);
  });

  it("don't fold while text in them is selected or the focus is in them", () => {
    const again = chat({ messages: [first, answer] });
    document.getSelection()?.selectAllChildren(screen.getByText("On every line."));
    again({ messages: [first, answer, second], sent: 1 });
    expect(screen.getByText("On every line.")).toBeTruthy();
    document.getSelection()?.removeAllRanges();
    screen.getAllByRole("button", { name: "Copy" }).at(-1)?.focus();
    again({ messages: [first, answer, second, answer2, you("u3", "Next")], sent: 2 });
    expect(screen.getByText("Fix it", { selector: ".kd-said *" })).toBeTruthy();
  });

  it("leave the log at its end when you open the session, and each time you come back to it", () => {
    const { scrollTo, landings } = layout({ u1: [-50, 0], u2: [0, 1400] });
    const messages = [first, answer, second, answer2];
    const at = (inView: boolean) => (
      <InViewContext.Provider value={inView}>
        <ChatLog {...base} messages={messages} />
      </InViewContext.Provider>
    );
    const { rerender } = render(at(true));
    expect(new Set(landings)).toEqual(new Set(["end"]));
    // Also when you had scrolled up, with nothing new since.
    scrollTo(200);
    rerender(at(false));
    landings.length = 0;
    rerender(at(true));
    expect(landings).toEqual(["end"]);
  });

  it("keep your place behind one of the session's own tabs, unless something has happened since", () => {
    const { resize, scrollTo, landings } = layout({ u1: [-50, 0], u2: [0, 1400] });
    const again = chat({ messages: [first, answer, second, answer2] });
    scrollTo(200);
    landings.length = 0;
    resize(0);
    resize(600);
    expect(landings).toEqual([]);
    resize(0);
    again({ messages: [first, answer, second, claude("a2", [said("Fixed.")])] });
    resize(600);
    expect(landings).toEqual(["end"]);
  });

  it("stay at the end as more is drawn under the newest once you have opened it, until you press something", () => {
    const { grow, landings } = layout({ u1: [-50, 0], u2: [0, 1400] });
    chat({ messages: [first, answer, second, answer2] });
    landings.length = 0;
    grow();
    expect(landings).toEqual(["end"]);
    fireEvent.pointerDown(document.body);
    grow();
    expect(landings).toEqual(["end"]);
  });

  it("stay where you scroll to without a press, as a screen reader does, while more is drawn", () => {
    const { grow, scrollTo, landings } = layout({ u1: [-50, 0], u2: [0, 1400] });
    chat({ messages: [first, answer, second, answer2] });
    scrollTo(200);
    landings.length = 0;
    grow();
    expect(landings).toEqual([]);
  });

  it("follow on at the bottom when you come back while Claude works", () => {
    const { resize, landings } = layout({ u1: [0, 1400] });
    chat({ messages: [asked("u1", "Go")], busy: true, working: true });
    landings.length = 0;
    resize(0);
    resize(600);
    expect(landings).toEqual(["end"]);
  });

  it("keep your place when the newest turn ends or waits, and say so in a strip with the way there", () => {
    const { scrollTo, landings, tops } = layout({ u1: [0, 500], u2: [900, 2000] });
    const running = { messages: [first, answer, asked("u2", "Fix it"), answer2], busy: true };
    const again = chat({ ...running, working: true });
    scrollTo(100);
    landings.length = 0;
    const jump = () => screen.queryByRole("button", { name: "Jump to latest" });
    again({ working: false, waiting: { since: undefined, what: "to run a command" } });
    expect(document.querySelector(".kd-missed")?.textContent).toMatch(/^Waiting for you to run a command/);
    again({ working: true });
    expect(jump()).toBeNull();
    again({ messages: [first, answer, second, answer2], busy: false, working: false });
    expect(document.querySelector(".kd-missed")?.textContent).toMatch(/^Done 09:15.* Fixed now\./);
    expect(landings).toEqual([]);
    tops.u2 = [0, 1100];
    fireEvent.click(jump() as HTMLElement);
    expect(landings).toEqual(["u2"]);
    expect(jump()).toBeNull();
    expect(document.activeElement).toBe(document.querySelector(".kd-chat"));
  });

  it("glide to the newest turn's start on Jump to latest, in a scroll of the log's own", () => {
    const { scrollTo, landings, tops } = layout({ u1: [0, 500], u2: [900, 2000] });
    vi.stubGlobal("matchMedia", windowOf(true));
    const glide = vi.fn();
    Element.prototype.scrollBy = glide;
    const again = chat({ messages: [first, answer, asked("u2", "Fix it"), answer2], busy: true, working: true });
    document.body.dataset.opened = "";
    onTestFinished(() => {
      delete document.body.dataset.opened;
      Reflect.deleteProperty(Element.prototype, "scrollBy");
      vi.unstubAllGlobals();
    });
    scrollTo(100);
    again({ messages: [first, answer, second, answer2], busy: false, working: false });
    landings.length = 0;
    tops.u2 = [900, 2000];
    fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
    expect(glide).toHaveBeenCalledWith({ top: expect.any(Number), behavior: "smooth" });
    expect(landings).toEqual([]);
  });

  it("keep the log at its end when you open a session that waits on you, or come back to it", () => {
    const { resize, landings } = layout({ u1: [-50, 0], u2: [0, 1400] });
    const waiting = { since: undefined, what: "to pick" };
    const again = chat({ messages: [first, answer, asked("u2", "Fix it")], busy: true, waiting });
    expect(landings.at(-1)).toBe("end");
    resize(0);
    again({ messages: [first, answer, asked("u2", "Fix it"), answer2] });
    landings.length = 0;
    resize(600);
    expect(landings).toEqual(["end"]);
  });

  it("say how your ! command ended in the strip, and nothing before it has", () => {
    const { scrollTo } = layout({ u1: [0, 500], u2: [900, 2000] });
    const strip = () => document.querySelector(".kd-missed")?.textContent;
    const missed = vi.fn();
    const again = chat({ messages: [first, answer], onMissed: missed });
    scrollTo(100);
    const ran = [first, answer, you("u2", "! ls")];
    again({ messages: ran });
    expect(strip()).toBeUndefined();
    again({ messages: ran, busy: true, working: true });
    const metadata = { [BASH_FLAG]: { command: "ls", output: "", exitCode: 1, timedOut: false } };
    const printed: UIMessage = { id: "o", role: "system", parts: [], metadata };
    again({ messages: [...ran, printed], busy: true, working: true });
    expect(strip()).toBeUndefined();
    expect(missed).not.toHaveBeenCalledWith(true);
    again({ messages: [...ran, printed] });
    expect(strip()).toMatch(/^Your command failed exit code 1/);
  });

  it("say nothing in the strip of a turn that hasn't started, or whose end isn't known", () => {
    const { scrollTo } = layout({ u1: [0, 500], u2: [900, 2000] });
    const again = chat({ messages: [first, answer] });
    scrollTo(100);
    const started = { metadata: { [TURN_FLAG]: { startedAt: at(9, 59) } } };
    for (const turn of [you("u2", "Fix it"), { ...you("u2", "Fix it"), ...started }]) {
      again({ messages: [first, answer, turn] });
      expect(document.querySelector(".kd-missed")).toBeNull();
      again({ messages: [first, answer, turn], busy: true, working: true });
      again({ messages: [first, answer, turn] });
      expect(document.querySelector(".kd-missed")).toBeNull();
    }
  });

  it("say under the newest what it started that still runs, in place of Done, and in the strip", () => {
    const tests = { id: "b1", kind: "shell", description: "Run the tests", startedAt: Date.now() - 4 * 60_000 };
    const server = { ...tests, id: "b2", server: true as const };
    const { scrollTo } = layout({ u1: [0, 500], u2: [900, 2000] });
    const again = chat({ messages: [first, answer, asked("u2", "Fix it"), answer2], busy: true, working: true });
    const strip = () => document.querySelector(".kd-missed")?.textContent;
    const ends = () => [...document.querySelectorAll(".kd-turn-state")].map((e) => e.textContent).at(-1);
    scrollTo(100);
    const over = { messages: [first, answer, second, answer2], busy: false, working: false };
    again({ ...over, stillRuns: [tests, server] });
    expect(ends()).toBe("Still runningRun the tests, 4 min");
    expect(strip()).toMatch(/^Still runningRun the tests|^Still running Run the tests/);
    again({ ...over, stillRuns: [server] });
    expect(ends()).toMatch(/^Done in .+, a server still runs$/);
  });

  it("say nothing of an end that you see", () => {
    const { scrollTo } = layout({ u1: [0, 100], u2: [100, 2000] });
    const again = chat({ messages: [first, answer, asked("u2", "Fix it"), answer2], busy: true, working: true });
    scrollTo(100);
    again({ messages: [first, answer, second, answer2], busy: false, working: false });
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
  });

  it("cost nothing while the newest streams, and never draw their answers, in a session of 400 turns", () => {
    const old = Array.from({ length: 400 }, (_, i) => [
      asked(`u${i}`, `Question ${i}`, {}),
      claude(`a${i}`, [...read(`r${i}`), said(`Result ${i}.\n\nThe rest of answer ${i}.`)]),
    ]).flat();
    const streaming = (text: string) => [...old, asked("now", "Go on"), claude("new", [said(text)])];
    const spy = vi.spyOn(receiptMod, "turnParts");
    const again = chat({ messages: streaming("Part"), busy: true, working: true });
    expect(folds()).toHaveLength(400);
    expect(screen.queryByText(/The rest of answer/)).toBeNull();
    expect(document.querySelectorAll(".kd-reply, .kd-receipt")).toHaveLength(1);
    spy.mockClear();
    again({ messages: streaming("Part two") });
    expect(spy).toHaveBeenCalledOnce();
  });
});

describe("a turn after which you started its session again", () => {
  const AT = new Date(2026, 11, 23, 13, 45).getTime();
  const again = { at: AT + 120_000, left: "14 turns in · 3 files not committed" };
  const restarted = (id: string, by: object): UIMessage => ({
    ...you(id, "You were stopped."),
    metadata: { [SAID_FLAG]: by },
  });
  const messages = (info: TurnInfo, by: object = { who: "moonvane", label: "restart", again }) => [
    { ...you("u", "Rebase it"), metadata: { [TURN_FLAG]: info } },
    claude("a", [said("On it.")]),
    restarted("m", by),
    claude("b", [said("Going on.")]),
  ];
  const done: TurnInfo = { startedAt: AT, endedAt: AT, end: "done", stored: true };
  const broke: TurnInfo = { ...done, end: "error", error: "API Error: 529 overloaded_error" };
  const when = clockTime(again.at, AT);
  const fold = (at = 0) => document.querySelectorAll(".kd-fold")[at]?.textContent;

  it("says that the process ended in it, and MoonVane's message that you started it again", () => {
    vi.setSystemTime(AT + 180_000);
    const by = { who: "moonvane", label: "restart", again: { ...again, cut: true } };
    const view = log({ messages: messages(done, by) });
    expect(fold()).toContain("The session's process ended. 14 turns in · 3 files not committed");
    expect(screen.getByRole("heading", { name: "MoonVane" })).toBeTruthy();
    expect(screen.getByText(`You started it again at ${when}.`)).toBeTruthy();
    view.unmount();
    log({ messages: [...messages(done, by), you("n", "Next")] });
    expect(fold(1)).toContain(`MoonVane: You started it again at ${when}.`);
  });

  it("stays as it was when it had ended before", () => {
    log({ messages: messages(broke) });
    expect(fold()).toContain("Claude stopped halfway. The API was overloaded.");
    cleanup();
    log({ messages: messages(done) });
    expect(fold()).not.toContain("process ended");
  });

  it("says why a coordinator stopped and when you started it, folded and opened", () => {
    vi.setSystemTime(AT + 180_000);
    const wake = { at: AT, headline: "#4220 ended a turn", more: 0 };
    const stopped = { at: again.at, error: "API Error: 529 overloaded_error", tries: 3 };
    log({ messages: messages(broke, { who: "moonvane", label: "wake", wake, again: stopped }) });
    expect(fold()).toContain(
      `The coordinator stopped. The request failed three times. You started it again at ${when}`,
    );
    openAll();
    expect(document.querySelector(".kd-ended-title")?.textContent).toBe(
      "The coordinator stopped. The request failed three times.",
    );
  });
});

describe("rewinding when files have changed", () => {
  const first = you("u1", "Why is it off?");
  const second = you("u2", "Fix it");
  const chat = [first, claude("a1", [said("It rounds twice.")]), second, claude("a2", [said("Fixed.")])];
  const file = (path: string, more: Partial<FileSince> = {}): FileSince => ({
    ...{ path, status: "modified", added: 2, removed: 1, binary: false, outside: false },
    ...more,
  });
  const files = [
    file("src/total.ts"),
    file("src/new.ts", { status: "added" }),
    file("src/now.ts", { status: "renamed", oldPath: "src/was.ts" }),
    file("src/email.tsx", { outside: true }),
    file("src/both.ts", { editors: { self: true, others: ["Refund rounding"] } }),
  ];
  const asking = (since: () => Promise<FilesSince | null>, putBack = vi.fn(async () => undefined)) => {
    const view = log({ messages: chat, visible: true, rewindFiles: { since: vi.fn(since), putBack } });
    return { ...view, putBack };
  };
  const press = async (name: string | RegExp) => {
    await act(async () => void fireEvent.click(screen.getByRole("button", { name })));
  };
  const key = async (k: string) => {
    vi.advanceTimersByTime(1000);
    await act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: k }));
  };
  const asks = () => screen.queryByRole("group", { name: "Rewind to here" });
  const ticks = () => within(asks() ?? document.body).getAllByRole<HTMLInputElement>("checkbox");

  it("asks which go back, with those that someone else changed too not ticked, and ↵ puts them back before it rewinds", async () => {
    const order: string[] = [];
    const putBack = vi.fn(async () => void order.push("files"));
    const { onRewind } = asking(async () => ({ files, seen: "tree" }), putBack);
    onRewind.mockImplementation(() => void order.push("talk"));
    await press("Rewind to here");
    expect(onRewind).not.toHaveBeenCalled();
    expect(asks()?.textContent).toContain("Put the files back too? 5 have changed since this message.");
    expect(document.activeElement).toBe(asks());
    expect(ticks().map((t) => [t.parentElement?.textContent, t.checked])).toEqual([
      ["total.ts+2−1", true],
      ["new.tsnew", true],
      ["now.tsrenamed", true],
      ["email.tsx+2−1You or a command changed it", false],
      ["both.ts+2−1Refund rounding changed it", false],
    ]);
    await key("Enter");
    expect(putBack).toHaveBeenCalledExactlyOnceWith(
      second,
      ["src/total.ts", "src/new.ts", "src/now.ts", "src/was.ts"],
      "tree",
    );
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(second, ["total.ts", "new.ts", "now.ts"]);
    expect(order).toEqual(["files", "talk"]);
    expect(asks()).toBeNull();
  });

  it("puts back what you tick, and can't put back nothing", async () => {
    const { putBack } = asking(async () => ({ files: files.slice(2, 4), seen: "tree" }));
    await press("Rewind to here");
    await act(async () => void fireEvent.click(ticks()[0] as Element));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Rewind and put files back/ }).disabled).toBe(true);
    await key("Enter");
    expect(asks()).toBeTruthy();
    await act(async () => void fireEvent.click(ticks()[1] as Element));
    await press(/^Rewind and put 1 back/);
    expect(putBack).toHaveBeenCalledExactlyOnceWith(second, ["src/email.tsx"], "tree");
  });

  it("rewinds only the conversation on E, and nothing on Esc", async () => {
    const { onRewind, putBack } = asking(async () => ({ files, seen: "tree" }));
    await press("Rewind to here");
    await key("Escape");
    expect(asks()).toBeNull();
    expect(onRewind).not.toHaveBeenCalled();
    await press("Rewind to here");
    await key("e");
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(second);
    expect(putBack).not.toHaveBeenCalled();
  });

  it.each([
    ["no file changed", { files: [], seen: "tree" }],
    ["MoonVane doesn't have the folder from then", null],
  ])("rewinds at once when %s", async (_, since) => {
    const { onRewind } = asking(async () => since);
    await press("Rewind to here");
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(second);
    expect(asks()).toBeNull();
  });

  it("says why it couldn't read what changed, and still rewinds the conversation", async () => {
    const { onRewind } = asking(async () => {
      throw new Error("index.lock exists");
    });
    await press("Rewind to here");
    expect(asks()?.textContent).toContain("MoonVane couldn't read what changed since this message.");
    expect(screen.getByRole("alert").textContent).toBe("index.lock exists");
    await key("Enter");
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(second);
  });

  it("keeps the conversation when the files can't go back, says why, and lists them as they are now", async () => {
    const lists = [files, files.slice(0, 1)];
    const { onRewind } = asking(
      async () => ({ files: lists.shift() ?? [], seen: `tree ${lists.length}` }),
      vi.fn().mockRejectedValue(new Error("Changed again since you read them")),
    );
    await press("Rewind to here");
    await key("Enter");
    expect(onRewind).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Changed again since you read them");
    expect(ticks()).toHaveLength(1);
  });

  it("asks under the row of a folded turn, and goes for good once Claude is at work", async () => {
    const { rerender, onRewind, onStop } = asking(async () => ({ files, seen: "tree" }));
    const row = screen.getByRole("button", { name: /^Why is it off/ });
    fireEvent.contextMenu(row, { button: 2, clientX: 1, clientY: 1 });
    await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: "Rewind to here" })));
    expect(asks()?.closest(".kd-turn")?.previousElementSibling).toBe(row);
    const props = { sent: 0, onMissed: () => undefined, waiting: null, cards: null, onStop, messages: chat };
    rerender(<ChatLog {...props} busy working={false} onRewind={undefined} />);
    expect(asks()).toBeNull();
    rerender(<ChatLog {...props} busy={false} working={false} onRewind={onRewind} />);
    expect(asks()).toBeNull();
  });
});

describe("removing a turn", () => {
  const first = you("u1", "Why is it off?");
  const second = you("u2", "Fix it");
  const third = you("u3", "And the tests?");
  const chat = [
    ...[first, claude("a1", [said("It rounds twice.")]), second, claude("a2", [said("Fixed.")])],
    ...[third, claude("a3", [said("They pass.")])],
  ];
  const menu = (el: Element) => {
    const open = screen.queryByRole("menu");
    if (open) fireEvent.keyDown(open, { key: "Escape" });
    fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
    return screen.getAllByRole("menuitem").map((i) => i.textContent);
  };
  const row = (name: RegExp) => screen.getByRole("button", { name });
  const removes = () => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove this turn" }));
    return screen.queryByRole("group", { name: "Remove this turn" });
  };
  const key = (k: string) => {
    vi.advanceTimersByTime(1000);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: k });
  };

  it("asks under the turn's row, and ↵ removes it", () => {
    const onRemove = vi.fn();
    log({ messages: chat, onRemove, visible: true });
    expect(menu(row(/^Fix it/))).toEqual([...["Open turn", "Rewind to here", "Copy your message", "Remove this turn"]]);
    const asks = removes();
    expect(asks?.textContent).toContain(
      "Remove this turn? Claude forgets it, and the turn after it stays. Any file it changed stays as it is.",
    );
    expect(asks?.closest(".kd-turn")?.previousElementSibling).toBe(row(/^Fix it/));
    expect(document.activeElement).toBe(asks);
    expect(onRemove).not.toHaveBeenCalled();
    key("Enter");
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(second);
  });

  it("asks until the turn is gone or the chat says why not, and removes no other meanwhile", () => {
    const onRemove = vi.fn();
    const { rerender } = log({ messages: chat, onRemove, visible: true });
    menu(row(/^Fix it/));
    removes();
    key("Enter");
    key("Enter");
    expect(onRemove).toHaveBeenCalledOnce();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Remove/ }).disabled).toBe(true);
    expect(menu(row(/^Why is it off/))).not.toContain("Remove this turn");
    const why: UIMessage = {
      ...{ id: "n", role: "system", parts: [said("Couldn't remove the turn: Try again.")] },
      metadata: { [NOTICE_FLAG]: true },
    };
    rerender(<ChatLog {...idle} messages={[...chat, why]} onRemove={onRemove} visible />);
    expect(screen.queryByRole("group", { name: "Remove this turn" })).toBeNull();
    expect(menu(row(/^Why is it off/))).toContain("Remove this turn");
  });

  it("gives the focus back only when you are still in the question", () => {
    const field = document.body.appendChild(document.createElement("input"));
    onTestFinished(() => field.remove());
    log({ messages: chat, onRemove: vi.fn(), visible: true });
    row(/^Fix it/).focus();
    menu(row(/^Fix it/));
    removes();
    fireEvent.click(screen.getByRole("button", { name: /^Keep it/ }));
    expect(document.activeElement).toBe(row(/^Fix it/));
    menu(row(/^Fix it/));
    removes();
    field.focus();
    fireEvent.click(screen.getByRole("button", { name: /^Keep it/ }));
    expect(document.activeElement).toBe(field);
  });

  it("leaves the turns you had opened open, though their messages have other ids in the copy", () => {
    const timed = (m: UIMessage, startedAt: number): UIMessage => ({
      ...m,
      metadata: { [TURN_FLAG]: { startedAt, endedAt: startedAt + 1, end: "done" } },
    });
    const all = chat.map((m, i) => (m.role === "user" ? timed(m, i + 1) : m));
    const { rerender } = log({ messages: all });
    fireEvent.click(row(/^Why is it off/));
    const copy = (ms: UIMessage[]) => ms.map((m) => ({ ...m, id: `copy-${m.id}` }));
    rerender(<ChatLog {...idle} messages={[...copy(all.slice(0, 2)), removed, ...copy(all.slice(4))]} />);
    expect(screen.getByRole("button", { name: "Fold this turn" })).toBeTruthy();
    rerender(<ChatLog {...idle} messages={all} />);
    expect(screen.getByRole("button", { name: "Fold this turn" })).toBeTruthy();
    expect(row(/^Fix it/).getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps it on Esc, and doesn't act while its keys aren't the window's", () => {
    const onRemove = vi.fn();
    const { rerender } = log({ messages: chat, onRemove, visible: true });
    menu(row(/^Fix it/));
    removes();
    key("Escape");
    expect(screen.queryByRole("group", { name: "Remove this turn" })).toBeNull();
    rerender(<ChatLog {...idle} messages={chat} onRemove={onRemove} />);
    menu(row(/^Fix it/));
    expect(removes()).toBeTruthy();
    key("Enter");
    expect(onRemove).not.toHaveBeenCalled();
  });

  const idle = {
    ...{ busy: false, working: false, sent: 0, onMissed: () => undefined, waiting: null, cards: null },
    ...{ onStop: vi.fn(), onRewind: vi.fn() },
  };

  it("asks on Claude's side of a turn that stands open, and says what stops", () => {
    const task = { id: "t", kind: "bash", description: "Watch", startedAt: 0 };
    log({ messages: chat, onRemove: vi.fn(), stillRuns: [task] });
    menu(screen.getByText("And the tests?"));
    const asks = removes();
    expect(asks?.parentElement?.className).toBe("kd-turn-claude");
    expect(asks?.textContent).toContain(
      "Claude forgets it. Any file it changed stays as it is. What the session runs in the background stops.",
    );
  });

  it("goes for good once Claude is at work", () => {
    const onRemove = vi.fn();
    const { rerender } = log({ messages: chat, onRemove });
    menu(row(/^Fix it/));
    expect(removes()).toBeTruthy();
    rerender(<ChatLog {...idle} busy messages={chat} />);
    expect(screen.queryByRole("group", { name: "Remove this turn" })).toBeNull();
    rerender(<ChatLog {...idle} messages={chat} onRemove={onRemove} />);
    expect(screen.queryByRole("group", { name: "Remove this turn" })).toBeNull();
  });

  it("isn't offered for a message sent into a turn, or for a turn from before the newest compact", () => {
    const compact: UIMessage = { id: "c", role: "system", parts: [said("Sum")], metadata: { [COMPACT_FLAG]: {} } };
    const steered = { ...you("s", "Also the docs"), metadata: { [STEERED_FLAG]: true } };
    log({ messages: [...chat.slice(0, 2), compact, ...chat.slice(2), steered], onRemove: vi.fn() });
    expect(menu(row(/^Why is it off/))).not.toContain("Remove this turn");
    expect(menu(row(/^Fix it/))).toContain("Remove this turn");
    expect(menu(screen.getByText("Also the docs"))).not.toContain("Remove this turn");
  });

  it("isn't offered for the turn that Claude Code compacted the conversation in", () => {
    const at = 5000;
    const compact: UIMessage = { id: "c", role: "system", parts: [said("Sum")], metadata: { [COMPACT_FLAG]: { at } } };
    const began = (m: UIMessage, startedAt: number) => ({ ...m, metadata: { [TURN_FLAG]: { startedAt } } });
    log({ messages: [compact, began(second, at - 1), ...chat.slice(3, 4), began(third, at + 1)], onRemove: vi.fn() });
    expect(menu(row(/^Fix it/))).not.toContain("Remove this turn");
    expect(menu(screen.getByText("And the tests?"))).toContain("Remove this turn");
  });

  const removed: UIMessage = {
    ...{ id: "r", role: "system", parts: [said("Turn removed")] },
    metadata: { [REMOVED_FLAG]: true },
  };

  it("leaves a line in its place, with Put back", () => {
    const onPutBack = vi.fn();
    log({ messages: [...chat.slice(0, 2), removed, ...chat.slice(4)], onPutBack });
    const line = document.querySelector("[data-removed]");
    expect(line?.textContent).toBe(
      "Turn removed. Claude no longer knows it. Any file it changed stays as it is.Put back",
    );
    expect(line?.previousElementSibling).toBe(row(/^Why is it off/));
    expect(line?.nextElementSibling?.textContent).toContain("And the tests?");
    fireEvent.click(screen.getByRole("button", { name: "Put back" }));
    expect(onPutBack).toHaveBeenCalledOnce();
  });

  it("says where it came home from your server, and with what, as no turn", () => {
    const home = { at: Date.now(), from: "north", commits: 2, files: 1 };
    const by = (its: object): UIMessage => ({
      ...{ id: "h", role: "user", parts: [said("This session moved.")] },
      metadata: { [SAID_FLAG]: { who: "moonvane", label: "home", home: { ...home, ...its } } },
    });
    const turns = () => document.querySelectorAll(".kd-turn:not(.kd-turn-tail), .kd-fold").length;
    log({ messages: chat });
    const before = turns();
    cleanup();
    log({ messages: [...chat, by({})] });
    const line = () => document.querySelector(".kd-came-home")?.textContent;
    const at = clockTime(home.at, home.at);
    expect(line()).toBe(`Came home from north at ${at} with 2 commits and 1 file not committed`);
    expect(turns()).toBe(before);
    expect(screen.queryByText("This session moved.")).toBeNull();
    cleanup();
    log({ messages: [...chat, by({ commits: 0, files: 0 })] });
    expect(line()).toBe(`Came home from north at ${at}`);
  });

  it("leaves the line last when the newest turn was removed, and opens the one before", () => {
    log({ messages: [...chat.slice(0, 4), removed] });
    expect(rows()[0]?.[1]).toContain("Fixed.");
    expect(document.querySelector(".kd-turn")?.nextElementSibling?.hasAttribute("data-removed")).toBe(true);
    expect(screen.queryByRole("button", { name: "Put back" })).toBeNull();
  });
});

describe("where the conversation was compacted", () => {
  const at = new Date(2026, 11, 28, 16, 18).getTime();
  const compact = (id: string, info: object = { at, before: 142_000, after: 18_000 }): UIMessage => ({
    id,
    role: "system",
    parts: [said("**1. What you asked**\n\nWhy it is off.")],
    metadata: { [COMPACT_FLAG]: info },
  });
  const chat = [
    ...[you("u1", "Why is it off?"), claude("a1", [said("It rounds twice.")]), compact("c1")],
    ...[you("u2", "Fix it"), claude("a2", [said("Fixed.")])],
  ];
  const rowNames = () => [...document.querySelectorAll(".kd-fold")].map((r) => r.textContent);
  beforeEach(() => vi.setSystemTime(at + 60_000));

  it("has a row in its place, which says what it freed and when", () => {
    log({ messages: chat });
    expect(rowNames()[1]).toBe(
      `Compacted. Claude goes on from a summary. 142k tokens became 18k. ${clockTime(at, at)}`,
    );
    // The turns around it are as they were.
    expect(rowNames()[0]).toContain("It rounds twice.");
    expect(rows()[0]).toEqual([expect.stringContaining("Fix it"), expect.stringContaining("Fixed.")]);
    expect(rowNames()).toHaveLength(2);
  });

  it("opens the summary, which can't be rewound to or copied as yours, and folds it again", () => {
    log({ messages: chat });
    fireEvent.click(screen.getByRole("button", { name: /^Compacted/ }));
    const heading = screen.getByRole("heading", { name: "What Claude goes on from" });
    const turn = heading.closest<HTMLElement>(".kd-turn");
    if (!turn) throw new Error("no summary");
    expect(turn.textContent).toContain("Why it is off.");
    expect(within(turn).getByText(`${clockTime(at, at)}, 142k tokens became 18k`)).toBeTruthy();
    expect(within(turn).queryAllByRole("button")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Fold the summary" }));
    expect(screen.queryByRole("heading", { name: "What Claude goes on from" })).toBeNull();
  });

  it("stands after the newest turn when nothing was said since, and that turn stays open", () => {
    log({ messages: [...chat.slice(0, 2), compact("c1", {}), compact("c2")] });
    expect(rowNames()).toEqual([
      "Compacted. Claude goes on from a summary. ",
      `Compacted. Claude goes on from a summary. 142k tokens became 18k. ${clockTime(at, at)}`,
    ]);
    expect(rows()[0]?.[1]).toContain("It rounds twice.");
    expect(document.querySelector(".kd-turn")?.nextElementSibling?.textContent).toContain("Compacted");
  });

  it("stands before what Claude went on with when the turn's start isn't in the log", () => {
    log({ messages: [compact("c1"), claude("a1", [said("Going on.")]), you("u2", "Fix it")] });
    const row = document.querySelector(".kd-fold");
    expect(row?.textContent).toContain("Compacted");
    expect(row?.nextElementSibling?.textContent).toContain("Going on.");
  });

  const running = (words: string, compacting: TurnInfo["compacting"], more: Partial<TurnInfo> = {}): UIMessage => ({
    ...you("u2", words),
    metadata: { [TURN_FLAG]: { startedAt: at + 18_000, compacting, ...more } },
  });

  it("says Compacting in place of your /compact while it runs, under the turn you read, and then has the row there", () => {
    const messages = [...chat.slice(0, 2), running("/compact", { asked: true, tokens: 142_000 })];
    const { onStop, rerender } = log({ messages, busy: true, working: true });
    expect(rows()[0]?.[1]).toContain("It rounds twice.");
    expect(rows()[1]).toEqual(["Compacting142k tokens so farWorking42sStopEsc", "ClaudeSumming up the conversation"]);
    expect(document.querySelectorAll(".kd-turn-mine[data-compact]")).toHaveLength(1);
    expect(screen.queryByText("/compact")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Stop/ }));
    expect(onStop).toHaveBeenCalledOnce();

    const props = { sent: 0, onStop, onRewind: vi.fn(), onMissed: () => undefined, waiting: null, cards: null };
    // Claude Code is done a moment before the summary stands there.
    rerender(<ChatLog messages={messages} busy={false} working={false} {...props} />);
    expect(rows()[1]?.[0]).toBe("Compacting142k tokens so far");
    rerender(<ChatLog messages={[...chat.slice(0, 2), compact("c1")]} busy={false} working={false} {...props} />);
    expect(rowNames()).toHaveLength(1);
    expect(rowNames()[0]).toContain("Compacted. Claude goes on from a summary.");
    expect(rows()[0]?.[1]).toContain("It rounds twice.");
  });

  it("says that Claude Code compacts by itself in the turn, whose words stay yours", () => {
    const messages = [...chat.slice(0, 2), running("Fix it", { asked: false }), claude("a2", [bash])];
    log({ messages, busy: true, working: true });
    expect(rows()[0]?.[0]).toContain("Fix it");
    expect(screen.getByText("Compacting the conversation")).toBeTruthy();
    expect(document.querySelector("[data-compact]")).toBeNull();
  });

  it("says why your /compact failed, without a rewind, which Claude Code can't do to a command", () => {
    const error = "Error during compaction: API Error: 529 Overloaded";
    const messages = [
      ...chat.slice(0, 2),
      running("/compact", undefined, { endedAt: at + 30_000, end: "error", error }),
      claude("a2", [said(error)]),
    ];
    log({ messages });
    const band = document.querySelector<HTMLElement>(".kd-ended-error");
    expect(band?.querySelector("h4")?.textContent).toBe("The conversation wasn't compacted. The API was overloaded.");
    expect(band?.textContent).toContain("Claude still has the whole conversation. Send /compact to try again.");
    expect(band?.querySelector("button")).toBeNull();
    expect(screen.getAllByText(error)).toHaveLength(1);
    expect(screen.getByText("/compact")).toBeTruthy();
  });
});
