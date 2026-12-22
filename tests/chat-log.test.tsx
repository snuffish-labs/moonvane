// @vitest-environment jsdom
import { BASH_FLAG, STEERED_FLAG, STOPPED_WAITING, TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ChatLog, phaseOf } from "../src/renderer/chat/ChatLog.js";
import { elapsed } from "../src/renderer/chat/turn.js";
import * as receiptMod from "../src/renderer/chat/turn-steps.js";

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
  const handlers = { onStop: vi.fn(), onStarter: vi.fn(), onRewind: vi.fn() };
  const view = render(
    <ChatLog
      messages={[]}
      busy={false}
      working={false}
      starters={[["Map this folder", "/vc:explain "]]}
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
/** Each row's two sides as text, without Rewind and Copy: yours, then Claude's. */
const rows = () => [...document.querySelectorAll(".kd-turn")].map((row) => [...row.children].map(withoutActions));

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

  it("offers starters in an empty chat, and drops them once the chat has messages", () => {
    const { onStarter, rerender } = log();
    fireEvent.click(screen.getByRole("button", { name: "Map this folder" }));
    expect(onStarter).toHaveBeenCalledWith("/vc:explain ");
    rerender(
      <ChatLog
        messages={[you("u", "Hi")]}
        busy={false}
        working={false}
        starters={[["Map this folder", "/vc:explain "]]}
        waiting={null}
        cards={null}
        onStop={vi.fn()}
        onStarter={vi.fn()}
        onRewind={undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: "Map this folder" })).toBeNull();
  });

  it("has a row per turn: your words on your side, what Claude did on its own, and the cards after them", () => {
    const notice: UIMessage = { id: "n", role: "system", parts: [said("Stopped.")], metadata: { vcNotice: true } };
    log({
      messages: [you("u", "Go"), claude("a", [said("Done")]), notice, you("u2", "More"), claude("a2", [said("Ok")])],
      cards: <div className="card">A question</div>,
      onRewind: undefined,
    });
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
    const props = { busy: false, working: false, starters: [], waiting: null, cards, onRewind: undefined };
    const fns = { onStop: vi.fn(), onStarter: vi.fn() };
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
    });
    expect(spy.mock.calls.filter(([[m]]) => m?.id === "a1")).toHaveLength(1);
    spy.mockClear();
    rerender(
      <ChatLog
        messages={[u1, a1, u2, claude("a2", [said("Part 1 + Part 2")])]}
        busy
        working
        starters={[]}
        waiting={null}
        cards={null}
        onStop={vi.fn()}
        onStarter={vi.fn()}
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
