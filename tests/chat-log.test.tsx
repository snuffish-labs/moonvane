// @vitest-environment jsdom
import { BASH_FLAG, STEERED_FLAG, TURN_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { ChatLog, elapsed, phaseOf } from "../src/renderer/chat/ChatLog.js";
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
  const handlers = { onStop: vi.fn(), onStarter: vi.fn(), onRewind: vi.fn(), onSendNow: vi.fn() };
  const view = render(
    <ChatLog
      messages={[]}
      busy={false}
      working={false}
      starters={[["Map this folder", "/vc:explain "]]}
      cards={null}
      queued={[]}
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

  it("shows messages sent while Claude works on your side after the running turn, until they go", () => {
    const { rerender } = log({
      messages: [you("u", "Go"), claude("a", [said("On it")])],
      busy: true,
      working: true,
      queued: [{ id: "q1", text: "Also fix the tests" }],
    });
    const queued = screen.getByText("Also fix the tests");
    expect(queued.closest(".kd-turn-mine")?.textContent).toBe("QueuedAlso fix the testsSend now");
    expect(screen.getByText("Working").compareDocumentPosition(queued)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    rerender(
      <ChatLog
        messages={[you("u", "Go"), claude("a", [said("On it")]), you("q1", "Also fix the tests")]}
        busy
        working
        starters={[]}
        cards={null}
        queued={[]}
        onSendNow={() => undefined}
        onStop={vi.fn()}
        onStarter={vi.fn()}
        onRewind={undefined}
      />,
    );
    expect(screen.getAllByText("Also fix the tests")).toHaveLength(1);
  });

  it("sends a queued message now when its Send now is pressed", () => {
    const { onSendNow } = log({ busy: true, working: true, queued: [{ id: "q1", text: "Also fix the tests" }] });
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    expect(onSendNow).toHaveBeenCalledWith("q1");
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
        cards={null}
        queued={[]}
        onSendNow={() => undefined}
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
    const props = { busy: false, working: false, starters: [], queued: [], cards, onRewind: undefined };
    const fns = { onSendNow: vi.fn(), onStop: vi.fn(), onStarter: vi.fn() };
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
        cards={null}
        queued={[]}
        onSendNow={() => undefined}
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
