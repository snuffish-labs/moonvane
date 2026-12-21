// @vitest-environment jsdom
import { STEERED_FLAG, TURN_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import "./setup-ui-sdk.js";
import { ClaudeTurn } from "../src/renderer/chat/ClaudeTurn.js";
import {
  finalReplies,
  groupTurns,
  nowDoing,
  type ToolCall,
  toolLine,
  toolResults,
  turnBlocks,
  turnEnding,
  turnResult,
} from "../src/renderer/chat/turn.js";

afterEach(cleanup);

function call(id: string, name: string, input: Record<string, unknown>): ToolCall {
  return { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" };
}
const result = (toolCallId: string, state: "complete" | "error"): MessagePart => ({
  type: "tool-result",
  toolCallId,
  content: "",
  state,
});
const said = (content: string): MessagePart => ({ type: "text", content });
const claude = (id: string, parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const you = (id: string, content: string): UIMessage => ({ id, role: "user", parts: [said(content)] });

const read = (id: string) => call(id, "Read", { file_path: `src/${id}.ts` });

describe("toolLine", () => {
  it("names the tool and what it touched, cut at 120 characters", () => {
    expect(toolLine(call("1", "Bash", { command: "npm test" }))).toBe("Bash · npm test");
    expect(toolLine(call("2", "Bash", { command: "x".repeat(200) }))).toBe(`Bash · ${"x".repeat(120)}…`);
  });

  it("says a screen waits for Send, and what a subagent was asked", () => {
    expect(toolLine(call("1", "mcp__vc__show_screen", { file: "pick.html" }))).toBe(
      "show_screen · pick.html · waiting for Send",
    );
    expect(toolLine(call("2", "Agent", { subagent_type: "Explore", description: "Find the hub" }))).toBe(
      "Agent · Explore · Find the hub",
    );
  });

  it("reads arguments still streaming as no input yet", () => {
    const streaming: ToolCall = {
      type: "tool-call",
      id: "1",
      name: "Read",
      arguments: '{"file_pa',
      state: "input-streaming",
    };
    expect(toolLine(streaming)).toBe("Read");
  });
});

describe("turnBlocks", () => {
  it("folds three or more calls in a row, and keeps a screen waiting for Send out of the fold", () => {
    const screenCall = call("s", "mcp__vc__show_screen", { file: "a.html" });
    const message = claude("m", [read("a"), read("b"), screenCall, read("c"), read("d"), read("e")]);
    expect(turnBlocks(message, false, new Set()).map((b) => b.kind)).toEqual(["tool", "tool", "tool", "group"]);
  });

  it("drops AskUserQuestion and empty text without splitting a run, and names Claude once", () => {
    const ask = call("q", "AskUserQuestion", {});
    const message = claude("m", [said("First"), read("a"), said("  "), ask, read("b"), read("c"), said("Second")]);
    const blocks = turnBlocks(message, false, new Set());
    expect(blocks.map((b) => b.kind)).toEqual(["text", "group", "text"]);
  });

  it("shows an empty thinking block only while it is the live part", () => {
    const message = claude("m", [said("Hi"), { type: "thinking", content: "" }]);
    expect(turnBlocks(message, true, new Set()).map((b) => b.kind)).toEqual(["text", "thinking"]);
    expect(turnBlocks(message, false, new Set()).map((b) => b.kind)).toEqual(["text"]);
  });
});

describe("finalReplies", () => {
  it("marks each finished turn's last text, not the one still running", () => {
    const messages = [
      you("u1", "Go"),
      claude("a1", [said("Looking"), read("a"), said("Done")]),
      you("u2", "More"),
      claude("a2", [said("On it")]),
    ];
    expect([...finalReplies(messages, true)]).toEqual(["a1:2"]);
    expect([...finalReplies(messages, false)]).toEqual(["a1:2", "a2:0"]);
  });
});

describe("nowDoing", () => {
  const called = (name: string, description: string): ToolCall => ({
    type: "tool-call",
    id: "c",
    name,
    arguments: "",
    input: { description },
    state: "input-complete",
  });

  it("takes a command's or an agent's own words, cut when long, and no other tool's", () => {
    expect(nowDoing(called("Bash", "Running the tests"))).toBe("Running the tests");
    expect(nowDoing(called("Agent", "Find every price"))).toBe("Find every price");
    expect(nowDoing(called("Bash", "x".repeat(200)))).toHaveLength(121);
    expect(nowDoing(called("mcp__tracker__create_issue", "A whole issue"))).toBe("Running create_issue");
  });
});

describe("groupTurns", () => {
  const ids = (messages: UIMessage[]) =>
    groupTurns(messages).map((t) => [t.user?.id ?? null, ...t.rest.map((m) => m.id)]);

  it("puts everything until the user's next message in one turn, a ! command in its own", () => {
    const output: UIMessage = { id: "out", role: "system", parts: [] };
    const all = [you("u1", "Go"), claude("a1", []), you("b", "! ls"), output, you("u2", "More"), claude("a2", [])];
    expect(ids(all)).toEqual([
      ["u1", "a1"],
      ["b", "out"],
      ["u2", "a2"],
    ]);
  });

  it("keeps a message sent into a running turn in that turn", () => {
    const steered = { ...you("s", "also this"), metadata: { [STEERED_FLAG]: true } };
    expect(ids([you("u1", "Go"), claude("a1", []), steered, claude("a2", [])])).toEqual([["u1", "a1", "s", "a2"]]);
  });

  it("keeps what stands before the first message of the user's", () => {
    expect(ids([claude("a0", []), you("u1", "Go"), claude("a1", [])])).toEqual([
      [null, "a0"],
      ["u1", "a1"],
    ]);
  });
});

describe("turnEnding", () => {
  const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).getTime();
  const now = at(21, 12, 0);
  const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  it("says how the turn ended, after how long and when", () => {
    const startedAt = at(21, 10, 5);
    const endedAt = at(21, 10, 19);
    const ending = (end: "done" | "stopped" | "error") => turnEnding({ startedAt, endedAt, end }, now);
    expect(ending("done")).toEqual({ end: "done", title: "Done in 14 min", detail: time(endedAt) });
    expect(ending("stopped")).toMatchObject({ title: "You stopped it", detail: `${time(endedAt)}, after 14 min` });
    expect(ending("error")).toMatchObject({ title: "Ended with an error", detail: `${time(endedAt)}, after 14 min` });
    expect(turnEnding({ startedAt }, now)).toBeNull();
  });

  it("writes short and long turns, and the day when it wasn't today", () => {
    const ended = (endedAt: number, ms: number) => turnEnding({ startedAt: endedAt - ms, endedAt, end: "done" }, now);
    const yesterday = at(20, 17, 6);
    expect(ended(at(21, 9, 0), 40_000)?.title).toBe("Done in 40 s");
    expect(ended(at(21, 9, 0), 65 * 60_000)?.title).toBe("Done in 1 h 5 min");
    expect(ended(yesterday, 60_000)?.detail).toBe(`${time(yesterday)} yesterday`);
    expect(ended(at(3, 9, 0), 60_000)?.detail).toContain(
      new Date(2026, 11, 3).toLocaleDateString([], { day: "numeric", month: "short" }),
    );
  });
});

describe("turnResult", () => {
  const turn = (text: string, end: "done" | "stopped" | null = "done") => {
    const info = { startedAt: 1, ...(end ? { endedAt: 2, end } : {}) };
    const [t] = groupTurns([
      { ...you("u", "Fix it"), metadata: { [TURN_FLAG]: info } },
      claude("a", [said("Looking."), read("x"), said(text)]),
    ]);
    if (!t) throw new Error("no turn");
    return turnResult(t);
  };

  it("is the last reply when it opens with a short paragraph", () => {
    expect(turn("Fixed `round`.\n\nThe rest.")).toEqual({ key: "a:2", source: "Fixed `round`.\n\nThe rest." });
    expect(turn("x".repeat(100))?.key).toBe("a:2");
  });

  it.each([
    ["a long paragraph", `${"x".repeat(101)}\n\nMore.`],
    ["a heading", "# Fixed\n\nMore."],
    ["a list", "- Fixed\n- Tested"],
    ["a sentence that introduces what follows", "Here is what I changed:\n\n- One"],
  ])("is none when the reply opens with %s", (_, text) => {
    expect(turn(text)).toBeNull();
  });

  it("is none when the turn ended on a tool call, as at its turn limit", () => {
    const user = { ...you("u", "Fix it"), metadata: { [TURN_FLAG]: { startedAt: 1, endedAt: 2, end: "done" } } };
    const [t] = groupTurns([user, claude("a", [said("Let me look.")]), claude("b", [read("x")])]);
    expect(t && turnResult(t)).toBeNull();
  });

  it("is none while the turn runs, and when it was stopped", () => {
    expect(turn("Fixed.", null)).toBeNull();
    expect(turn("Fixed.", "stopped")).toBeNull();
  });
});

describe("ClaudeTurn", () => {
  it("tells a diff's added and removed lines apart", () => {
    const message = claude("m", [said("```diff\n@@ -1 +1 @@\n-old\n+new\n same\n```")]);
    const { container } = render(
      <ClaudeTurn message={message} results={new Map()} live={false} replies={new Set()} result={null} />,
    );
    const lines = [...container.querySelectorAll(".kd-code-diff")];
    expect(lines.map((l) => [l.getAttribute("data-kind"), l.textContent])).toEqual([
      ["hunk", "@@ -1 +1 @@\n"],
      ["del", "-old\n"],
      ["add", "+new\n"],
      [null, " same\n"],
    ]);
  });

  it("leaves out the paragraph the result line shows", () => {
    const message = claude("m", [said("Fixed it.\n\nThe rest.")]);
    const { container } = render(
      <ClaudeTurn message={message} results={new Map()} live={false} replies={new Set(["m:0"])} result="m:0" />,
    );
    expect(container.querySelector(".kd-md")?.innerHTML).toBe("<p>The rest.</p>");
  });

  it("keeps a code block's Wrap when the turn ends and the result line takes the first paragraph", () => {
    const message = claude("m", [said("Fixed it.\n\n```ts\nconst a = 1;\n```")]);
    const shared = { message, results: new Map(), live: false, replies: new Set<string>() };
    const { rerender } = render(<ClaudeTurn {...shared} result={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Wrap/ }));
    rerender(<ClaudeTurn {...shared} result="m:0" />);
    expect(screen.queryByText("Fixed it.")).toBeNull();
    expect(screen.getByRole("button", { name: /Wrap/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows each call's status in words and its mark, failed ones as ✗", () => {
    const message = claude("m", [read("a"), read("b")]);
    const results = toolResults([message, claude("r", [result("a", "error")])]);
    const { container } = render(
      <ClaudeTurn message={message} results={results} live replies={new Set()} result={null} />,
    );
    const lines = [...container.querySelectorAll(".kd-tool")];
    expect(lines.map((l) => l.getAttribute("data-status"))).toEqual(["error", "running"]);
    expect(lines[0]?.textContent).toBe("✗failed: Read · src/a.ts");
    expect(lines[1]?.textContent).toContain("running: Read · src/b.ts");
  });

  it("an unanswered call is stopped, not running, once the turn has ended", () => {
    const message = claude("m", [read("a")]);
    const { container } = render(
      <ClaudeTurn message={message} results={new Map()} live={false} replies={new Set()} result={null} />,
    );
    expect(container.querySelector(".kd-tool")?.getAttribute("data-status")).toBe("idle");
  });

  it("a group's summary shows the tally, failures and the call running now", () => {
    const message = claude("m", [read("a"), read("b"), call("c", "Bash", { command: "npm test" })]);
    const results = toolResults([claude("r", [result("a", "complete"), result("b", "error")])]);
    const { container } = render(
      <ClaudeTurn message={message} results={results} live replies={new Set()} result={null} />,
    );
    const summary = container.querySelector(".kd-tools > summary")?.textContent;
    expect(summary).toContain("3 tool calls · Read 2, Bash · 1 failed");
    expect(container.querySelector(".kd-tools-now")?.textContent).toBe("Bash · npm test");
  });

  it("gives the final reply a Preview of its Markdown", async () => {
    const message = claude("m", [said("Not yet"), said("# Done")]);
    render(<ClaudeTurn message={message} results={new Map()} live={false} replies={new Set(["m:1"])} result={null} />);
    expect(screen.getAllByRole("button", { name: "Preview" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(dialog.querySelector("h1")?.textContent).toBe("Done");
  });

  it("keeps the live thinking block open and folds it once Claude moves on", () => {
    const thinking: MessagePart = { type: "thinking", content: "Weighing it" };
    const { container, rerender } = render(
      <ClaudeTurn message={claude("m", [thinking])} results={new Map()} live replies={new Set()} result={null} />,
    );
    expect(container.querySelector("details.kd-think")?.hasAttribute("open")).toBe(true);
    expect(container.querySelector("summary")?.textContent).toBe("Thinking…");
    rerender(
      <ClaudeTurn
        message={claude("m", [thinking, said("Ok")])}
        results={new Map()}
        live
        replies={new Set()}
        result={null}
      />,
    );
    expect(container.querySelector("details.kd-think")?.hasAttribute("open")).toBe(false);
    expect(container.querySelector("summary")?.textContent).toBe("Thought");
  });
});
