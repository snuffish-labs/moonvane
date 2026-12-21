// @vitest-environment jsdom
import type { Card, SubagentInfo } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SubagentSlot } from "../src/renderer/session/types.js";
import "./setup-ui-sdk.js";
import { agentStats, Subagents } from "../src/renderer/chat/Subagents.js";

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

function slotOf(over: Partial<SubagentSlot> = {}) {
  const overlay = vi.fn((children: ReactNode) => children);
  return { list: [agent()], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay, ...over };
}

describe("the subagents", () => {
  it("say how long each ran, its tools and tokens", () => {
    expect(agentStats(agent(), 35_000)).toBe("Running · 34s · 1 tool · 1.5k tokens");
    expect(agentStats(agent({ status: "completed", endedAt: 4_000, background: true, tokens: 18_000 }), 0)).toBe(
      "Done · background · 3s · 1 tool · 18k tokens",
    );
  });

  it("show a bar while agents run, with the newest one's tool, and stop it", () => {
    const slot = slotOf();
    render(<Subagents cards={[]} slot={slot} />);
    const bar = screen.getByRole("button", { name: /1 agent running/ });
    expect(bar.textContent).toContain("Explore · Find auth code · Grep · login");
    expect(bar.lastElementChild?.className).toBe("kd-kbd");
    fireEvent.click(screen.getByRole("button", { name: "Stop Explore · Find auth code" }));
    expect(slot.stop).toHaveBeenCalledWith("task1");
    cleanup();
    render(<Subagents cards={[]} slot={slotOf({ list: [agent({ status: "completed" })] })} />);
    expect(screen.queryByRole("button", { name: /agent running/ })).toBeNull();
  });

  it("open the panel from the bar on the newest agent, with its steps, and close on Escape", () => {
    render(<Subagents cards={[]} slot={slotOf({ list: [agent({ id: "old", description: "Old" }), agent()] })} />);
    fireEvent.click(screen.getByRole("button", { name: /1 agent running|2 agents running/ }));
    const panel = screen.getByRole("dialog", { name: "Subagents" });
    const shown = within(panel).getByRole("region", { name: "Explore · Find auth code" });
    expect(within(shown).getByText("Searching the repo")).toBeTruthy();
    expect(within(shown).getByText("Grep · login")).toBeTruthy();
    expect(within(shown).getByText("2 earlier steps are not kept.")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /^Explore · Old/ }));
    expect(within(panel).getByRole("region", { name: "Explore · Old" })).toBeTruthy();
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Subagents" })).toBeNull();
  });

  it("open with ⇧⌘A only from the session shown, not a hidden or quiet one", () => {
    const { container } = render(<Subagents cards={[]} slot={slotOf({ list: [] })} />);
    const hidden = document.body.appendChild(document.createElement("div"));
    hidden.hidden = true;
    hidden.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("dialog", { name: "Subagents" })).toBeNull();
    const quiet = document.body.appendChild(document.createElement("div"));
    quiet.toggleAttribute("data-quiet", true);
    quiet.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("dialog", { name: "Subagents" })).toBeNull();
    document.body.append(container);
    fireEvent.keyDown(window, { key: "A", ctrlKey: true, shiftKey: true });
    expect(screen.getByRole("dialog", { name: "Subagents" }).textContent).toContain("No agents in this session yet.");
  });

  it("send a note with the pinned steps by their number, and clear the pins once it reached Claude", () => {
    const slot = slotOf();
    const { rerender } = render(<Subagents cards={[]} slot={slot} />);
    fireEvent.click(screen.getByRole("button", { name: /1 agent running/ }));
    const panel = screen.getByRole("dialog", { name: "Subagents" });
    fireEvent.click(within(panel).getAllByRole("button", { name: "Pin" })[1] as HTMLElement);
    expect(within(panel).getByText("1 pinned step go with it")).toBeTruthy();
    const box = within(panel).getByLabelText("Note to Claude about this agent");
    fireEvent.change(box, { target: { value: "skip the tests folder" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(slot.note).toHaveBeenCalledWith("task1", "skip the tests folder", [3]);
    act(() => rerender(<Subagents cards={[]} slot={{ ...slot, noteSent: { id: "task1", n: 1 } }} />));
    expect(within(panel).getByText("Pin steps to quote them")).toBeTruthy();
  });

  it("keep an agent's pins while the user looks at another, and open the panel in the view's overlay", () => {
    const slot = slotOf({ list: [agent({ id: "old", description: "Old" }), agent()] });
    render(<Subagents cards={[]} slot={slot} />);
    fireEvent.click(screen.getByRole("button", { name: /agents running/ }));
    expect(slot.overlay).toHaveBeenCalled();
    const panel = screen.getByRole("dialog", { name: "Subagents" });
    fireEvent.click(within(panel).getAllByRole("button", { name: "Pin" })[0] as HTMLElement);
    fireEvent.click(within(panel).getByRole("button", { name: /^Explore · Old/ }));
    expect(within(panel).getByText("Pin steps to quote them")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /^Explore · Find auth code/ }));
    expect(within(panel).getByText("1 pinned step go with it")).toBeTruthy();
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
    render(<Subagents cards={cards} slot={slot} />);
    expect(screen.getByRole("button", { name: /agents running/ }).textContent).toContain(
      "2 agents running · 1 waiting",
    );
    // Outside the panel, ⌘. is vc's Stop Claude, not this.
    fireEvent.keyDown(window, { key: ".", ctrlKey: true });
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /agents running/ }));
    const panel = screen.getByRole("dialog", { name: "Subagents" });
    fireEvent.keyDown(panel, { key: ".", ctrlKey: true });
    expect(stop.mock.calls).toEqual([["a"], ["b"]]);
    expect(within(panel).getByRole("button", { name: /^Explore · Find auth code\s*Waiting for you/ })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /^Stop all/ }));
    expect(stop).toHaveBeenCalledTimes(4);
  });

  it("can't stop or send a note while the session can't take it", () => {
    render(<Subagents cards={[]} slot={slotOf({ stop: undefined })} />);
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /1 agent running/ }));
    expect(screen.getByLabelText("Note to Claude about this agent")).toHaveProperty("disabled", true);
  });
});

describe("an agent's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const names = () => screen.getAllByRole("menuitem").map((i) => i.textContent);

  it("on the bar opens the agent as the bar does, or stops it as Stop does, with the bar outlined", () => {
    const slot = slotOf();
    render(<Subagents cards={[]} slot={slot} />);
    const bar = screen.getByRole("button", { name: /1 agent running/ }).closest(".kd-agents-bar") as Element;
    rightClick(bar);
    expect(screen.getByRole("menu", { name: "Explore · Find auth code" })).toBeTruthy();
    expect(bar.hasAttribute("data-open")).toBe(true);
    expect(names()).toEqual([expect.stringMatching(/^Open.*A$/), "Stop"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Stop" }));
    expect(slot.stop).toHaveBeenCalledExactlyOnceWith("task1");
    expect(screen.queryByRole("dialog", { name: "Subagents" })).toBeNull();
    rightClick(bar);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Open/ }));
    expect(screen.getByRole("region", { name: "Explore · Find auth code" })).toBeTruthy();
  });

  it("on the bar offers no Stop where the session can't stop an agent", () => {
    render(<Subagents cards={[]} slot={slotOf({ stop: undefined })} />);
    rightClick(screen.getByRole("button", { name: /1 agent running/ }).closest(".kd-agents-bar") as Element);
    expect(names()).toEqual([expect.stringMatching(/^Open/)]);
  });

  it("in the panel opens an agent from its row, and stops it only while it runs", () => {
    const slot = slotOf({
      list: [agent({ id: "old", description: "Old", status: "completed", endedAt: 4_000 }), agent()],
    });
    render(<Subagents cards={[]} slot={slot} />);
    fireEvent.click(screen.getByRole("button", { name: /1 agent running/ }));
    const panel = screen.getByRole("dialog", { name: "Subagents" });
    const rowOf = (name: RegExp) => within(panel).getByRole("button", { name }).closest(".kd-agents-menu") as Element;
    rightClick(rowOf(/^Explore · Old/));
    expect(screen.getByRole("menu", { name: "Explore · Old" })).toBeTruthy();
    expect(rowOf(/^Explore · Old/).hasAttribute("data-open")).toBe(true);
    // A right-click is not a pick: the agent shown stays.
    expect(within(panel).getByRole("region", { name: "Explore · Find auth code" })).toBeTruthy();
    expect(names()).toEqual(["Open"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(within(panel).getByRole("region", { name: "Explore · Old" })).toBeTruthy();
    rightClick(rowOf(/^Explore · Find auth code/));
    expect(names()).toEqual(["Open", "Stop"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Stop" }));
    expect(slot.stop).toHaveBeenCalledExactlyOnceWith("task1");
  });
});
