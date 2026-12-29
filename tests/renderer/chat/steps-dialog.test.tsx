// @vitest-environment jsdom
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { AgentsContext } from "../../../src/renderer/chat/agents.js";
import { ClaudeTurn } from "../../../src/renderer/chat/ClaudeTurn.js";
import { OutputsContext } from "../../../src/renderer/chat/outputs.js";
import { toolResults } from "../../../src/renderer/chat/turn.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const said = (content: string): MessagePart => ({ type: "text", content });
const call = (id: string, name: string, input: Record<string, unknown>, content = "", failed = false) =>
  [
    { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content, state: failed ? "error" : "complete" },
  ] as MessagePart[];
const you = { id: "u", role: "user", parts: [said("Move the refunds over.\n\nAll of them.")] } as UIMessage;
const PARTS = [
  { type: "thinking", content: "Weighing it" } as MessagePart,
  ...call("r", "Read", { file_path: "/w/refund.ts" }, "1 const a = 1;"),
  said("Three places round by themselves.\n\nI start with the refunds."),
  ...call("t1", "Bash", { command: "npm test" }, "Exit code 1\n 2 failed", true),
  ...call("e", "Edit", { file_path: "/w/refund.ts", old_string: "round(a)", new_string: "vat(a)" }, "updated"),
  ...call("t2", "Bash", { command: "npm run check" }, "Exit code 2", true),
  said("All moved."),
];

const MIN = 60_000;
function turn(parts: MessagePart[], read?: (call: string) => Promise<string | null>) {
  const messages: UIMessage[] = [{ id: "m", role: "assistant", parts }];
  const drawn = (more: MessagePart[] = []) => {
    const all: UIMessage[] = [{ id: "m", role: "assistant", parts: [...parts, ...more] }];
    return (
      <OutputsContext.Provider value={read ?? null}>
        <ClaudeTurn
          messages={all}
          asked={you}
          results={toolResults(all)}
          live={false}
          result={null}
          info={{ startedAt: 0, endedAt: 18 * MIN, end: "done" }}
        />
      </OutputsContext.Provider>
    );
  };
  const { rerender } = render(drawn());
  return { messages, more: (parts: MessagePart[]) => rerender(drawn(parts)) };
}
const open = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  return screen.getByRole("dialog", { name: "What this turn did" });
};
const rows = (dialog: HTMLElement) =>
  within(within(dialog).getByRole("list", { name: "Steps" }))
    .getAllByRole("button")
    .map((b) => b.textContent);
const picked = (dialog: HTMLElement) => dialog.querySelector('[aria-current="true"]')?.textContent;
const shown = (dialog: HTMLElement) => within(dialog).getByRole("region", { name: "The step" });
const press = (key: string) => {
  const at = document.querySelector('[role="dialog"] [aria-current="true"]');
  if (at) fireEvent.keyDown(at, { key });
};

describe("every step of a turn", () => {
  it("lists them in order under what Claude wrote, with what the turn was about", () => {
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    expect(rows(dialog)).toEqual([
      "ThoughtWeighing it",
      "✓Read/w/refund.tsdone",
      "Three places round by themselves.",
      "✗Rannpm test2 failed",
      "✓Edited/w/refund.ts+1−1done",
      "✗Rannpm run checkexit code 2",
      "All moved.",
    ]);
    expect(dialog.textContent).toContain("Move the refunds over. · 18 min");
  });

  it("shows the picked one whole, and goes on with J, K and the arrows from the list", () => {
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    expect(shown(dialog).textContent).toContain("Weighing it");
    press("j");
    expect(document.activeElement?.textContent).toBe("✓Read/w/refund.tsdone");
    expect(shown(dialog).textContent).toContain("1 const a = 1;");
    expect(dialog.textContent).toContain("Step 2 of 5");
    press("j");
    expect(shown(dialog).textContent).toContain("I start with the refunds.");
    press("k");
    expect(picked(dialog)).toBe("✓Read/w/refund.tsdone");
    fireEvent.click(within(dialog).getByText("npm test"));
    expect(shown(dialog).textContent).toContain("Exit code 1\n 2 failed");
    expect(shown(dialog).textContent).toContain("after “Three places round by themselves.”");
    press("j");
    expect(shown(dialog).textContent).toContain("-round(a)\n+vat(a)");
  });

  it("stops at the ends", () => {
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    const button = (name: RegExp) => within(dialog).getByRole<HTMLButtonElement>("button", { name });
    expect(button(/^Previous/).disabled).toBe(true);
    press("k");
    expect(picked(dialog)).toBe("ThoughtWeighing it");
    fireEvent.click(within(dialog).getByText("All moved."));
    expect(button(/^Next ?J/).disabled).toBe(true);
  });

  it("goes to the next step that failed with N, and round to the first", () => {
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    const at = () => {
      press("n");
      return picked(dialog);
    };
    expect([at(), at(), at()]).toEqual([
      "✗Rannpm test2 failed",
      "✗Rannpm run checkexit code 2",
      "✗Rannpm test2 failed",
    ]);
  });

  it("goes to it on a changed key alone, and shows that key", () => {
    bindKeys({ "steps.nextFailure": "X" });
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    press("n");
    expect(picked(dialog)).toBe("ThoughtWeighing it");
    expect(within(dialog).getByRole("button", { name: /^Next failure/ }).textContent).toBe("Next failureX");
    press("x");
    expect(picked(dialog)).toBe("✗Rannpm test2 failed");
  });

  it("has no Next failure where nothing failed", () => {
    turn(call("r", "Read", { file_path: "/w/a.ts" }, "a"));
    expect(within(open("Show the step")).queryByRole("button", { name: /Next failure/ })).toBeNull();
  });

  it("keeps to one kind of step under its tab, and leaves out the kinds with none", () => {
    turn(PARTS);
    const dialog = open("All 5 steps, in order");
    expect(
      within(dialog)
        .getAllByRole("tab")
        .map((t) => t.textContent),
    ).toEqual(["All 5", "Changed 1", "Ran 2", "Read 1"]);
    fireEvent.click(within(dialog).getByRole("tab", { name: "Ran 2" }));
    expect(rows(dialog)).toEqual(["✗Rannpm test2 failed", "✗Rannpm run checkexit code 2"]);
    expect(shown(dialog).textContent).toContain("2 failed");
    expect(dialog.textContent).toContain("Step 3 of 5");
  });

  it("opens on a group's own kind from its rest", () => {
    turn(Array.from({ length: 8 }, (_, i) => call(`c${i}`, "Bash", { command: `echo ${i}` }, `${i}`)).flat());
    expect(within(open("2 more")).getByRole("tab", { name: "Ran 8" }).getAttribute("aria-selected")).toBe("true");
  });

  it("stays at the picked step while the turn goes on", () => {
    const { more } = turn(PARTS);
    const dialog = open("All 5 steps, in order");
    press("j");
    more(call("r2", "Read", { file_path: "/w/b.ts" }, "b"));
    expect(picked(dialog)).toBe("✓Read/w/refund.tsdone");
    expect(dialog.textContent).toContain("Step 2 of 6");
  });
});

it("leaves the keys to a code block opened large over it", async () => {
  turn(PARTS);
  const dialog = open("All 5 steps, in order");
  press("n");
  fireEvent.click(within(shown(dialog)).getByRole("button", { name: /^Open/ }));
  const large = await screen.findByRole("dialog", { name: "File preview" });
  fireEvent.keyDown(within(large).getByRole("textbox"), { key: "j" });
  expect(picked(dialog)).toBe("✗Rannpm test2 failed");
});

it("shows what a subagent in the background came back with, not that it was started", () => {
  const agent = {
    id: "a",
    toolUseId: "g",
    status: "running",
    result: null,
    summary: null,
    steps: [],
    startedAt: 0,
    endedAt: 1,
  };
  const parts = call("g", "Agent", { description: "Look", prompt: "Look hard" }, "Async agent launched");
  const drawn = (info: object) => (
    <AgentsContext.Provider value={{ list: [info], asking: new Set(), open: () => undefined } as never}>
      <ClaudeTurn
        messages={[{ id: "m", role: "assistant", parts }]}
        results={toolResults([{ id: "m", role: "assistant", parts }])}
        live={false}
        result={null}
      />
    </AgentsContext.Provider>
  );
  const { rerender } = render(drawn(agent));
  const dialog = open("Show the step");
  expect(shown(dialog).textContent).toContain("It still runs.");
  expect(shown(dialog).textContent).not.toContain("launched");
  rerender(drawn({ ...agent, status: "completed", result: "None is left." }));
  expect(shown(dialog).textContent).toContain("None is left.");
});

describe("a long output, whose middle the session left out", () => {
  const cut = `${"a".repeat(200)}\n…\n${"b".repeat(1800)}`;
  const long = call("t", "Bash", { command: "npm test" }, cut);

  it("is read whole once its step is opened", async () => {
    const asked: string[] = [];
    let give: (all: string) => void = () => undefined;
    turn(long, (id) => {
      asked.push(id);
      return new Promise((done) => {
        give = done;
      });
    });
    expect(asked).toEqual([]);
    const dialog = open("Show the step");
    expect(asked).toEqual(["t"]);
    expect(shown(dialog).textContent).toContain("Its middle is left out. Reading all of it…");
    await act(async () => give("all of the output"));
    expect(shown(dialog).textContent).toContain("all of the output");
    expect(shown(dialog).textContent).not.toContain("left out");
  });

  it("isn't asked for where the step doesn't show it", () => {
    const read = vi.fn(async () => null);
    turn(call("e", "Edit", { file_path: "/w/a.ts", old_string: "a", new_string: "b" }, cut), read);
    expect(shown(open("Show the step")).textContent).not.toContain("left out");
    expect(read).not.toHaveBeenCalled();
  });

  it("is asked for again where Claude Code hasn't kept it yet", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const read = vi.fn(async () => (read.mock.calls.length > 1 ? "all of the output" : null));
    turn(long, read);
    const dialog = open("Show the step");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(shown(dialog).textContent).toContain("all of the output");
    cleanup();
    turn(long, async () => null);
    const gone = open("Show the step");
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(shown(gone).textContent).toContain("Its middle is left out: Claude Code hasn't kept all of it.");
  });

  it("says that it is cut, and why the rest can't be read", async () => {
    turn(long, async () => {
      throw new Error("EACCES");
    });
    expect((await within(open("Show the step")).findByRole("alert")).textContent).toBe(
      "Its middle is left out, and reading all of it failed: EACCES",
    );
    cleanup();
    turn(long);
    expect(within(open("Show the step")).getByText("Its middle is left out.")).toBeTruthy();
  });
});
