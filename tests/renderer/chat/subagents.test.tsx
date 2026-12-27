// @vitest-environment jsdom
import type { Card, SubagentInfo } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubagentSlot } from "../../../src/renderer/session/types.js";
import "../../helpers/setup-ui-sdk.js";
import { AskedRows } from "../../../src/renderer/chat/AskedRows.js";
import { agentStats, Subagents as Session } from "../../../src/renderer/chat/Subagents.js";
import type { Row } from "../../../src/renderer/chat/turn-steps.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

afterEach(cleanup);

const agent = (over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id: "task1",
  toolUseId: "call1",
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: "Look for the login flow",
  status: "running",
  background: false,
  startedAt: 1_000,
  endedAt: null,
  tokens: 1500,
  toolUses: 1,
  summary: null,
  result: null,
  steps: [
    { kind: "text", text: "Searching the repo" },
    { kind: "tool", id: "r1", name: "Grep", detail: "login", status: "running" },
  ],
  droppedSteps: 2,
  ...over,
});

type Slot = Omit<SubagentSlot, "shown" | "show" | "pane">;
const slotOf = (over: Partial<Slot> = {}) => ({
  ...{ list: [agent()], stop: vi.fn(), note: vi.fn(), noteSent: null, ...over },
});

/** The session's view holds what the pane shows. */
function Subagents({ slot, ...rest }: Omit<ComponentProps<typeof Session>, "slot" | "onAsk"> & { slot: Slot }) {
  const [shown, show] = useState<SubagentSlot["shown"]>(null);
  return <Session {...rest} onAsk={() => undefined} slot={{ ...slot, shown, show, pane: (children) => children }} />;
}
const pane = () => screen.getByRole("region", { name: "Subagents" });
const noPane = () => expect(screen.queryByRole("region", { name: "Subagents" })).toBeNull();
/** The pane's rows, from the top, as they read. */
const paneRows = () =>
  [...pane().querySelectorAll(".kd-agents-row")].map((r) => r.querySelector(".kd-agents-open")?.textContent);

const CALLS = new Set(["call1"]);
const openPanel = () => fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });

/** The receipt's rows for the calls that asked, within the session's agents. */
function asked(slot: Slot, ids = ["call1"], cards: Card[] = []) {
  const rows = ids.map(
    (key): Row => ({
      key,
      label: `Asked by ${key}`,
      status: "done",
      path: null,
      surface: null,
      word: "",
      lines: null,
      done: 1,
      failed: 0,
    }),
  );
  return render(
    <Subagents cards={cards} slot={slot} calls={new Set(ids)}>
      <AskedRows rows={rows} onMore={() => undefined} />
    </Subagents>,
  ).container;
}
const rowTexts = (container: HTMLElement) => [...container.querySelectorAll("li")].map((li) => li.textContent);

describe("the subagents", () => {
  it("say how long each ran, its tools and tokens", () => {
    expect(agentStats(agent(), 35_000)).toBe("Explore · working for 34s · 1 tool · 1.5k tokens");
    expect(agentStats(agent({ status: "completed", endedAt: 4_000, background: true, tokens: 18_000 }), 0)).toBe(
      "Explore · done in 3s · background · 1 tool · 18k tokens",
    );
  });

  it("have a row each in the receipt: what they do now, for how long, and Stop", () => {
    vi.useFakeTimers({ now: 35_000, toFake: ["Date", "setInterval"] });
    const slot = slotOf();
    expect(rowTexts(asked(slot))).toEqual(["running: Asked by call1Grep · loginStop34s"]);
    fireEvent.click(screen.getByRole("button", { name: "Stop Explore · Find auth code" }));
    expect(slot.stop).toHaveBeenCalledWith("task1");
    vi.useRealTimers();
  });

  it("say what they came to when that is one short paragraph, and else only how long it took", () => {
    const ended = { status: "completed" as const, endedAt: 131_000 };
    const list = [
      agent({ ...ended, result: "**It found 6** in `src`, see [them](https://example.com).\n\n- One" }),
      agent({ ...ended, id: "b", toolUseId: "call2", result: `${"x".repeat(200)}` }),
      agent({ ...ended, id: "c", toolUseId: "call3", status: "failed" }),
    ];
    expect(rowTexts(asked(slotOf({ list }), ["call1", "call2", "call3", "unknown"]))).toEqual([
      "✓done: Asked by call1It found 6 in src, see them.2m 10s",
      "✓done: Asked by call22m 10s",
      "✗failed: Asked by call32m 10s",
      "✓Asked by unknowndone",
    ]);
  });

  it("never leave out one that still runs beside the turn, though its call has ended", () => {
    const ids = Array.from({ length: 8 }, (_, i) => `call${i + 1}`);
    const container = asked(slotOf(), ids);
    expect(rowTexts(container)).toHaveLength(6);
    expect(rowTexts(container)[0]).toContain("Asked by call1");
    expect(screen.getByRole("button", { name: "2 more" })).toBeTruthy();
  });

  it("keep what ticks out of what the chat reads aloud, but not that one waits for you", () => {
    const row = asked(slotOf()).querySelector("li") as HTMLElement;
    expect(within(row).getByText("Grep · login").closest("[aria-live]")?.getAttribute("aria-live")).toBe("off");
    expect(row.lastElementChild?.lastElementChild?.getAttribute("aria-live")).toBe("off");
    cleanup();
    asked(slotOf(), ["call1"], [{ id: "q", kind: "question", questions: [], agent: "task1" }]);
    expect(screen.getByText("Waiting for you").closest("[aria-live]")).toBeNull();
  });

  it("are counted over the message box while they run without a row, as one another agent started does", () => {
    const list = [
      agent({ status: "completed", endedAt: 4_000 }),
      agent({ id: "nested", description: "Nested", toolUseId: "inner", parentId: "task1" }),
      agent({ id: "loose", description: "Loose", toolUseId: null }),
      agent({ id: "over", toolUseId: null, status: "completed", endedAt: 4_000 }),
    ];
    const container = asked(slotOf({ list }));
    const rest = container.querySelector(".kd-agents-rest") as HTMLElement;
    expect(rest.textContent).toContain("2 more subagents running");
    fireEvent.click(within(rest).getByRole("button", { name: /^Subagents/ }));
    expect(screen.getByRole("region", { name: "Explore · Loose" })).toBeTruthy();
    cleanup();
    expect(asked(slotOf()).querySelector(".kd-agents-rest")).toBeNull();
  });

  it("open the panel from a row on that agent, and from the button with its key on the newest running one", () => {
    const list = [agent({ id: "old", description: "Old", toolUseId: "call0" }), agent()];
    asked(slotOf({ list }), ["call0", "call1"]);
    fireEvent.click(screen.getByRole("button", { name: /Asked by call0/ }));
    expect(screen.getByRole("region", { name: "Explore · Old" })).toBeTruthy();
    fireEvent.keyDown(pane(), { key: "Escape" });
    const button = screen.getByRole("button", { name: /^Subagents/ });
    expect(button.lastElementChild?.className).toBe("kd-kbd");
    fireEvent.click(button);
    expect(screen.getByRole("region", { name: "Explore · Find auth code" })).toBeTruthy();
  });

  it("open on all of them, each with what it does now, came to or failed on, and close on Escape", () => {
    const ended = { endedAt: 4_000, steps: [] };
    const list = [
      agent({ ...ended, id: "ok", description: "Read it", status: "completed", result: "**Six** places.\n\n- One" }),
      agent({ ...ended, id: "bad", description: "Run it", status: "failed", summary: "No database." }),
      agent({ ...ended, id: "cut", description: "Try it", status: "stopped" }),
      agent({ id: "new", description: "Begin", steps: [] }),
      agent(),
    ];
    render(<Subagents cards={[]} slot={slotOf({ list })} calls={CALLS} />);
    openPanel();
    expect(paneRows()).toEqual([
      "Find auth codeGrep · login",
      "BeginStarting",
      "Try itStopped",
      "Run itNo database.",
      "Read itSix places.",
    ]);
    expect(pane().textContent).toContain("2 work · 3 ended");
    const ring = screen.getByText("Run it").closest(".kd-agents-row")?.querySelector("[data-state]");
    expect(ring?.getAttribute("data-state")).toBe("error");
    fireEvent.keyDown(pane(), { key: "Escape" });
    noPane();
  });

  it("stand under the one that started them, with the one that waits first", () => {
    const list = [
      agent({ id: "asks", description: "Asks", parentId: "old" }),
      agent({ id: "old", description: "Old", status: "completed", endedAt: 4_000, result: "Six." }),
      agent({ id: "runs", description: "Runs" }),
      agent({ id: "lost", description: "Lost", parentId: "gone" }),
    ];
    const change = { path: "src/orders/refund.ts", isNew: false, lines: [] };
    const cards: Card[] = [
      { id: "e", kind: "approval", tool: "Edit", detail: "src/orders/refund.ts", change, rule: null, agent: "asks" },
    ];
    render(<Subagents cards={cards} slot={slotOf({ list })} calls={CALLS} />);
    openPanel();
    expect(paneRows()).toEqual([
      "OldSix.",
      "AsksWaits for you: wants to edit refund.ts",
      "LostGrep · login",
      "RunsGrep · login",
    ]);
    expect(screen.getByText("Asks").closest("ul")?.closest("li")?.textContent).toContain("Old");
  });

  it("open one from its row with its steps, and go back to its row with ⌫, but not from the note", () => {
    render(<Subagents cards={[]} slot={slotOf()} calls={CALLS} />);
    openPanel();
    fireEvent.click(within(pane()).getByRole("button", { name: /^Find auth code/ }));
    const shown = within(pane()).getByRole("region", { name: "Explore · Find auth code" });
    expect(within(shown).getByText("Searching the repo")).toBeTruthy();
    expect(within(shown).getByText("Grep · login")).toBeTruthy();
    expect(within(shown).getByText("2 earlier steps are not kept.")).toBeTruthy();
    expect(document.activeElement).toBe(pane());
    fireEvent.keyDown(screen.getByLabelText("Note to Claude about this agent"), { key: "Backspace" });
    expect(shown.isConnected).toBe(true);
    fireEvent.keyDown(pane(), { key: "Backspace" });
    expect(shown.isConnected).toBe(false);
    expect(document.activeElement).toBe(within(pane()).getByRole("button", { name: /^Find auth code/ }));
  });

  it("open with ⇧⌘A only from the session shown, not a hidden or quiet one", () => {
    const { container } = render(<Subagents cards={[]} slot={slotOf({ list: [] })} calls={CALLS} />);
    const hidden = document.body.appendChild(document.createElement("div"));
    hidden.hidden = true;
    hidden.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    noPane();
    const quiet = document.body.appendChild(document.createElement("div"));
    quiet.toggleAttribute("data-quiet", true);
    quiet.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    noPane();
    document.body.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    expect(pane().textContent).toContain("No subagents in this session.");
  });

  it("send a note with the quoted steps by their number, and clear the quotes once it reached Claude", () => {
    const slot = slotOf();
    const { rerender } = render(<Subagents cards={[]} slot={slot} calls={CALLS} />);
    openPanel();
    const panel = pane();
    fireEvent.click(within(panel).getByRole("button", { name: /^Find auth code/ }));
    const quotes = () => within(panel).queryByRole("list", { name: "Quoted in the note" })?.textContent;
    fireEvent.click(within(panel).getByText("Searching the repo"));
    fireEvent.click(within(panel).getByRole("button", { name: "Quote Grep · login" }));
    expect(quotes()).toBe("“Searching the repo”“Grep · login”");
    // Again takes it away.
    fireEvent.click(within(panel).getAllByText("Searching the repo")[0] as HTMLElement);
    expect(quotes()).toBe("“Grep · login”");
    const box = within(panel).getByLabelText("Note to Claude about this agent");
    fireEvent.change(box, { target: { value: "skip the tests folder" } });
    // A note about it from a surface's section is another one.
    act(() => rerender(<Subagents cards={[]} slot={{ ...slot, noteSent: { id: "task1", n: 1 } }} calls={CALLS} />));
    expect(quotes()).toBe("“Grep · login”");
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(slot.note).toHaveBeenCalledWith("task1", "skip the tests folder", [3]);
    act(() => rerender(<Subagents cards={[]} slot={{ ...slot, noteSent: { id: "task1", n: 2 } }} calls={CALLS} />));
    expect(quotes()).toBeUndefined();
  });

  it("keep a note and its quotes while the user looks at another agent or closes the pane", () => {
    const slot = slotOf({ list: [agent({ id: "old", description: "Old" }), agent()] });
    render(<Subagents cards={[]} slot={slot} calls={CALLS} />);
    const openRow = (name: RegExp) => fireEvent.click(within(pane()).getByRole("button", { name }));
    const box = () => screen.getByLabelText<HTMLTextAreaElement>("Note to Claude about this agent");
    openPanel();
    openRow(/^Find auth code/);
    fireEvent.click(within(pane()).getByText("Searching the repo"));
    fireEvent.change(box(), { target: { value: "half a note" } });
    openRow(/^‹ All 2/);
    openRow(/^Old/);
    expect(within(pane()).queryByText("“", { exact: false })).toBeNull();
    expect(box().value).toBe("");
    fireEvent.keyDown(box(), { key: "Escape" });
    noPane();
    openPanel();
    openRow(/^Find auth code/);
    expect(within(pane()).getByText("“", { exact: false }).textContent).toBe("“Searching the repo”");
    expect(box().value).toBe("half a note");
  });

  it("count the agents waiting on a card, and stop every running agent with Stop all or ⌘. in the panel", () => {
    const stop = vi.fn();
    const slot = slotOf({
      list: [agent({ id: "a" }), agent({ id: "b" }), agent({ id: "c", status: "completed" })],
      stop,
    });
    const cards: Card[] = [
      { id: "q", kind: "question", questions: [], agent: "b" },
      { id: "m", kind: "approval", tool: "Bash", detail: "ls", rule: null },
    ];
    render(<Subagents cards={cards} slot={slot} calls={CALLS} />);
    // Outside the panel, ⌘. is vc's Stop Claude, not this.
    fireEvent.keyDown(window, { key: ".", ctrlKey: true });
    expect(stop).not.toHaveBeenCalled();
    openPanel();
    const panel = pane();
    fireEvent.keyDown(panel, { key: ".", ctrlKey: true });
    expect(stop.mock.calls).toEqual([["a"], ["b"]]);
    expect(within(panel).getByRole("button", { name: /^Find auth code\s*Waits for you: has a question/ })).toBeTruthy();
    expect(panel.textContent).toContain("1 waits · 1 works · 1 ended");
    fireEvent.click(within(panel).getByRole("button", { name: /^Stop all/ }));
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it.each(NEW_KEYS)("open on their shortcut's changed key alone, %s, and Stop all has one of its own", (key) => {
    const off = { mac: false };
    const stop = vi.fn();
    bindKeys({ "session.subagents": key, "subagents.stop": key });
    // One that no call of the turn asked for, so it stands by itself.
    render(<Subagents cards={[]} slot={slotOf({ stop })} calls={new Set()} />);
    expect(screen.getByRole("button", { name: /^Subagents/ }).textContent).toBe(`Subagents${keyText(key, false)}`);
    pressKey("Mod+Shift+A", undefined, off);
    noPane();
    pressKey(key, undefined, off);
    const panel = pane();
    expect(within(panel).getByRole("button", { name: /^Stop all/ }).textContent).toBe(`Stop all${keyText(key, false)}`);
    pressKey("Mod+.", panel, off);
    expect(stop).not.toHaveBeenCalled();
    pressKey(key, panel, off);
    expect(stop).toHaveBeenCalledExactlyOnceWith("task1");
  });

  it("show the changed key under the turn that asked for them", () => {
    bindKeys({ "session.subagents": "F2" });
    asked(slotOf());
    expect(screen.getByRole("button", { name: /^Subagents/ }).textContent).toBe("SubagentsF2");
  });

  it("can't stop or send a note while the session can't take it", () => {
    render(<Subagents cards={[]} slot={slotOf({ stop: undefined })} calls={CALLS} />);
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
    openPanel();
    fireEvent.click(within(pane()).getByRole("button", { name: /^Find auth code/ }));
    expect(screen.getByLabelText("Note to Claude about this agent")).toHaveProperty("disabled", true);
  });
});

describe("an agent's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const names = () => screen.getAllByRole("menuitem").map((i) => i.textContent);

  it("on a receipt's row opens the agent, or stops it as Stop does, with the row outlined", () => {
    const slot = slotOf();
    asked(slot);
    const row = screen.getByRole("button", { name: /Asked by call1/ }).closest(".kd-asked") as Element;
    rightClick(row);
    expect(screen.getByRole("menu", { name: "Explore · Find auth code" })).toBeTruthy();
    expect(row.hasAttribute("data-open")).toBe(true);
    expect(names()).toEqual(["Open", "Stop"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Stop" }));
    expect(slot.stop).toHaveBeenCalledExactlyOnceWith("task1");
    rightClick(row);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(screen.getByRole("region", { name: "Explore · Find auth code" })).toBeTruthy();
  });

  it("on a receipt's row offers no Stop where the session can't stop an agent", () => {
    asked(slotOf({ stop: undefined }));
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
    rightClick(screen.getByRole("button", { name: /Asked by call1/ }).closest(".kd-asked") as Element);
    expect(names()).toEqual(["Open"]);
  });

  it("says in the row that an agent waits for the user", () => {
    asked(slotOf(), ["call1"], [{ id: "q", kind: "question", questions: [], agent: "task1" }]);
    expect(screen.getByRole("button", { name: /Asked by call1/ }).textContent).toContain("Waiting for you");
  });

  it("in the pane opens an agent from its row, and stops it only while it runs", () => {
    const slot = slotOf({
      list: [agent({ id: "old", description: "Old", status: "completed", endedAt: 4_000 }), agent()],
    });
    render(<Subagents cards={[]} slot={slot} calls={CALLS} />);
    openPanel();
    const rowOf = (name: RegExp) => within(pane()).getByRole("button", { name }).closest(".kd-agents-row") as Element;
    rightClick(rowOf(/^Find auth code/));
    expect(screen.getByRole("menu", { name: "Explore · Find auth code" })).toBeTruthy();
    expect(names()).toEqual(["Open", "Stop"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Stop" }));
    expect(slot.stop).toHaveBeenCalledExactlyOnceWith("task1");
    rightClick(rowOf(/^Old/));
    expect(rowOf(/^Old/).hasAttribute("data-open")).toBe(true);
    expect(names()).toEqual(["Open"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(within(pane()).getByRole("region", { name: "Explore · Old" })).toBeTruthy();
  });

  it("ignores ⇧⌘A while a dialog is open", () => {
    render(<Subagents cards={[]} slot={slotOf()} calls={CALLS} />);
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    dialog.remove();
    noPane();
  });
});
