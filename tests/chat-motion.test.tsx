// @vitest-environment jsdom
import type { ApprovalCard, SubagentInfo } from "@moonvane/core/protocol";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskedRows } from "../src/renderer/chat/AskedRows.js";
import { AgentsContext } from "../src/renderer/chat/agents.js";
import { Receipt } from "../src/renderer/chat/Receipt.js";
import type { Group, Row } from "../src/renderer/chat/turn-steps.js";
import { WaitingBand } from "../src/renderer/chat/WaitingBand.js";
import { windowOf } from "./setup-ui-sdk.js";

const row = (key: string): Row => ({
  key,
  label: key,
  status: "running",
  path: null,
  word: "",
  lines: null,
  done: 0,
  failed: 0,
});
const ran = (head: string, ...rows: Row[]): Group => ({
  kind: "ran",
  head,
  aside: "",
  lines: null,
  names: "",
  rows,
  more: 0,
});
const card: ApprovalCard = { id: "1", kind: "approval", tool: "Bash", detail: "npm test", rule: null };

describe("what moves in the chat", () => {
  /** The elements that were asked to move, oldest first. */
  let moved: Element[];
  let end: (() => void)[];
  let frames: (() => void)[];
  const frame = () => {
    for (const fn of frames.splice(0)) fn();
  };
  const animate = Element.prototype.animate;

  beforeEach(() => {
    moved = [];
    end = [];
    frames = [];
    Element.prototype.animate = function (this: Element) {
      moved.push(this);
      const move = { onfinish: () => undefined };
      end.push(() => move.onfinish());
      return move as unknown as Animation;
    };
    vi.stubGlobal("matchMedia", windowOf(true));
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => frames.push(fn));
  });
  afterEach(() => {
    cleanup();
    Element.prototype.animate = animate;
    vi.unstubAllGlobals();
  });

  const receipt = (group: Group, { live = true, waiting = false, opened = true } = {}) => (
    <div data-opened={opened ? "" : undefined} data-waiting={waiting ? "" : undefined}>
      <Receipt groups={[group]} live={live} onMore={() => undefined} />
    </div>
  );
  const texts = () => moved.map((el) => el.textContent);

  it("is a step that arrives and the words it changes, and not the steps already there", () => {
    const { rerender } = render(receipt(ran("Running 1", row("npm test"))));
    moved = [];
    rerender(receipt(ran("Running 2", row("npm test"), row("npm run lint"))));
    expect(texts()).toEqual(["Running 2", "npm run lintrunning"]);
    moved = [];
    rerender(receipt(ran("Running 2", row("npm test"), row("npm run lint")), { live: false }));
    expect(moved).toEqual([]);
  });

  it("is nothing in a turn that is over, while a card waits, in a chat that just opened, or with reduced motion", () => {
    render(receipt(ran("Ran 1 command", row("a")), { live: false }));
    render(receipt(ran("Ran 1 command", row("a")), { waiting: true }));
    render(receipt(ran("Ran 1 command", row("a")), { opened: false }));
    vi.stubGlobal("matchMedia", windowOf(false));
    render(receipt(ran("Ran 1 command", row("a"))));
    expect(moved).toEqual([]);
  });

  const band = (cards: ApprovalCard[]) => (
    <div data-opened="">
      <WaitingBand cards={cards} since={undefined} answer={vi.fn()} onReview={vi.fn()} onHandOff={vi.fn()}>
        {null}
      </WaitingBand>
    </div>
  );

  it("is the band, as it comes and once the last card is answered, but not between two cards", () => {
    const { container, rerender } = render(band([card, { ...card, id: "2" }]));
    const slot = container.querySelector(".kd-band-slot");
    expect(moved).toEqual([slot]);
    rerender(band([{ ...card, id: "2" }]));
    expect(moved).toHaveLength(1);
    rerender(band([]));
    frame();
    const leaving = moved[1] as HTMLElement;
    expect(leaving).not.toBe(slot);
    expect(leaving.textContent).toContain("npm test");
    expect([leaving.inert, leaving.hasAttribute("aria-live")]).toEqual([true, false]);
    expect(slot?.textContent).toBe("");
    end[1]?.();
    expect(container.querySelectorAll(".kd-band-slot")).toHaveLength(1);
  });

  it("never lays the band that leaves over the next card, or into a chat that is gone", () => {
    const next = { ...card, id: "2", detail: "npm run lint" };
    const { container, rerender, unmount } = render(band([card]));
    rerender(band([]));
    frame();
    expect(container.querySelectorAll(".kd-band-slot")).toHaveLength(2);
    rerender(band([next]));
    expect(container.querySelectorAll(".kd-band-slot")).toHaveLength(1);
    rerender(band([]));
    rerender(band([card]));
    frame();
    expect(container.querySelectorAll(".kd-band-slot")).toHaveLength(1);
    moved = [];
    unmount();
    container.remove();
    frame();
    expect(moved).toEqual([]);
  });

  it("is a subagent's row once, as it is asked, and not again when the session knows the agent", () => {
    const agent: SubagentInfo = {
      id: "t1",
      toolUseId: "call1",
      parentId: null,
      description: "Find auth code",
      agentType: "Explore",
      prompt: null,
      status: "running",
      background: false,
      startedAt: 0,
      endedAt: null,
      tokens: null,
      toolUses: 0,
      summary: null,
      result: null,
      steps: [],
      droppedSteps: 0,
    };
    const asked = (list: SubagentInfo[]) => (
      <AgentsContext.Provider value={{ list, asking: new Set(), stop: undefined, open: () => undefined }}>
        <div data-opened="" data-live="">
          <AskedRows rows={[row("call1")]} onMore={() => undefined} />
        </div>
      </AgentsContext.Provider>
    );
    const { rerender, container } = render(asked([]));
    expect(moved).toHaveLength(1);
    rerender(asked([agent]));
    expect(container.querySelector(".kd-asked")).not.toBeNull();
    expect(moved).toHaveLength(1);
  });

  it("leaves no copy of the band behind with reduced motion", () => {
    vi.stubGlobal("matchMedia", windowOf(false));
    const { container, rerender } = render(band([card]));
    rerender(band([]));
    frame();
    expect(container.textContent).toBe("");
    expect(moved).toEqual([]);
  });
});
