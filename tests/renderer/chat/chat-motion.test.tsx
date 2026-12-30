// @vitest-environment jsdom
import { type ApprovalCard, type SubagentInfo, TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskedRows } from "../../../src/renderer/chat/AskedRows.js";
import { AgentsContext } from "../../../src/renderer/chat/agents.js";
import { ChatLog } from "../../../src/renderer/chat/ChatLog.js";
import { Missed, type News } from "../../../src/renderer/chat/Missed.js";
import { slideOut } from "../../../src/renderer/chat/motion.js";
import { NotedGroups } from "../../../src/renderer/chat/NotedGroups.js";
import { Receipt } from "../../../src/renderer/chat/Receipt.js";
import type { Group, Row } from "../../../src/renderer/chat/turn-steps.js";
import { WaitingBand } from "../../../src/renderer/chat/WaitingBand.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

const row = (key: string): Row => ({
  key,
  label: key,
  status: "running",
  calls: [],
  surface: null,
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
    vi.restoreAllMocks();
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

  it("asks the page how long a move lasts once, and not each time something moves", () => {
    const { rerender } = render(receipt(ran("Running 1", row("a"))));
    const asked = vi.spyOn(window, "getComputedStyle");
    rerender(receipt(ran("Running 2", row("a"), row("b"))));
    rerender(receipt(ran("Running 3", row("a"), row("b"), row("c"))));
    expect(moved.length).toBeGreaterThan(4);
    expect(asked).not.toHaveBeenCalled();
  });

  it("is nothing in a turn that is over, while a card waits, in a chat that just opened, or with reduced motion", () => {
    render(receipt(ran("Ran 1 command", row("a")), { live: false }));
    render(receipt(ran("Ran 1 command", row("a")), { waiting: true }));
    render(receipt(ran("Ran 1 command", row("a")), { opened: false }));
    vi.stubGlobal("matchMedia", windowOf(false));
    render(receipt(ran("Ran 1 command", row("a"))));
    expect(moved).toEqual([]);
  });

  it("is an item or a choice Claude adds, and the count it changes", () => {
    const noted = (live: boolean, choices: string[], ...items: string[]) => (
      <div data-opened="">
        <NotedGroups
          live={live}
          noted={{
            items: items.map((text) => ({ text, status: "waiting" })),
            choices: choices.map((choice) => ({ choice, over: "b", why: "c" })),
          }}
        />
      </div>
    );
    const { rerender } = render(noted(true, ["Round once"], "Read", "Fix"));
    moved = [];
    rerender(noted(true, ["Round once", "Keep the old"], "Read", "Fix", "Test"));
    expect(texts()).toEqual(["0 of 3", "Test", "2", "Keep the oldInstead of b: c"]);
    moved = [];
    rerender(noted(false, ["Round once", "Keep the old"], "Read", "Fix", "Test"));
    expect(moved).toEqual([]);
  });

  const band = (cards: ApprovalCard[]) => (
    <div data-opened="">
      <WaitingBand cards={cards} since={undefined} answer={vi.fn()} onReview={vi.fn()} onHandOff={vi.fn()} childId="">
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

  it("is the strip under the older turns you read, as it comes and once you have jumped past it", () => {
    const strip = (news: News | null) => (
      <div data-opened="">
        <Missed news={news} onJump={() => undefined} />
      </div>
    );
    const { container, rerender } = render(strip({ ring: "done", what: "Done", detail: "in 14 min" }));
    expect(moved).toEqual([container.querySelector(".kd-missed-slot")]);
    rerender(strip(null));
    frame();
    expect(moved[1]?.textContent).toContain("in 14 min");
    end[1]?.();
    expect(container.querySelectorAll(".kd-missed-slot")).toHaveLength(1);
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
      <AgentsContext.Provider value={{ list, asking: new Map(), stop: undefined, open: () => undefined }}>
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

  describe("when a turn ends", () => {
    const said = (id: string, role: "user" | "assistant", content: string): UIMessage => ({
      id,
      role,
      parts: [{ type: "text", content }],
    });
    const turn = (info: Partial<TurnInfo>, { opened = true, waiting = false } = {}) => {
      const you = { ...said("u", "user", "Go"), metadata: { [TURN_FLAG]: { startedAt: 0, ...info } } };
      const runs = info.endedAt === undefined;
      return (
        <div data-opened={opened ? "" : undefined} data-waiting={waiting ? "" : undefined}>
          <ChatLog
            messages={[you, said("a", "assistant", "All tests pass.\n\nI fixed the rounding.")]}
            busy={runs}
            working={runs}
            sent={0}
            onMissed={() => undefined}
            waiting={null}
            cards={null}
            onStop={() => undefined}
            onRewind={undefined}
          />
        </div>
      );
    };
    const names = () => moved.map((el) => el.getAttribute("class"));

    /** Everything is this tall, and the line that says what Claude is doing 24px. */
    const tall = (height: number) => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, height));
      vi.spyOn(window, "getComputedStyle").mockReturnValue({
        getPropertyValue: (name: string) => ({ "--text-xl": "1.25rem", "--leading-xl": "1.2" })[name] ?? "",
        fontSize: "16px",
      } as CSSStyleDeclaration);
    };

    it("is its ring and words, and the result line that opens over the rest", () => {
      tall(90);
      const { rerender } = render(turn({}));
      moved = [];
      rerender(turn({ endedAt: 60_000, end: "done" }));
      frame();
      expect(names()).toEqual(["kd-ring", "kd-turn-state-text", "kd-result", "kd-reply"]);
      moved = [];
      rerender(turn({ endedAt: 60_000, end: "done" }));
      frame();
      expect(moved).toEqual([]);
    });

    it("leaves the rest where it is when the result line is no taller than what it replaces", () => {
      tall(24);
      const { rerender } = render(turn({}));
      moved = [];
      rerender(turn({ endedAt: 60_000, end: "done" }));
      frame();
      expect(names()).toEqual(["kd-ring", "kd-turn-state-text", "kd-result"]);
    });

    it("leaves the rest where it is when the log follows its end, or the result line is out of view above", () => {
      tall(90);
      const { rerender, container } = render(turn({}));
      const log = container.querySelector(".kd-chat") as HTMLElement;
      moved = [];
      rerender(turn({ endedAt: 60_000, end: "done" }));
      log.scrollTop += 78;
      frame();
      expect(names()).toEqual(["kd-ring", "kd-turn-state-text", "kd-result"]);
      cleanup();
      const above = render(turn({}));
      tall(0);
      moved = [];
      above.rerender(turn({ endedAt: 60_000, end: "done" }));
      frame();
      expect(names()).toEqual(["kd-ring", "kd-turn-state-text"]);
    });

    it("is the error's band, and only the ring and words when you stop an answer", () => {
      tall(90);
      const { rerender } = render(turn({}));
      moved = [];
      rerender(turn({ endedAt: 60_000, end: "error", error: "API Error: 529 overloaded_error" }));
      frame();
      expect(names().slice(0, 3)).toEqual(["kd-ring", "kd-turn-state-text", "kd-ended-error"]);
      cleanup();
      const stopped = render(turn({}));
      moved = [];
      stopped.rerender(turn({ endedAt: 60_000, end: "stopped", answered: true }));
      frame();
      expect(names()).toEqual(["kd-ring", "kd-turn-state-text"]);
    });

    it("is nothing for a turn that was over already, while a card waits, in a chat that just opened", () => {
      const over = { endedAt: 60_000, end: "done" } as const;
      render(turn(over));
      render(turn({}, { waiting: true })).rerender(turn(over, { waiting: true }));
      render(turn({}, { opened: false })).rerender(turn(over, { opened: false }));
      frame();
      expect(moved).toEqual([]);
    });
  });

  describe("when your next message goes in", () => {
    const you = (id: string, content: string): UIMessage => ({
      id,
      role: "user",
      parts: [{ type: "text", content }],
      metadata: { [TURN_FLAG]: { startedAt: 0, endedAt: 60_000, end: "done" } },
    });
    const chat = (sent: number, ...messages: UIMessage[]) => (
      <div className="kd-column" data-opened="">
        <ChatLog
          messages={messages}
          busy={false}
          working={false}
          sent={sent}
          onMissed={() => undefined}
          waiting={null}
          cards={null}
          onStop={() => undefined}
          onRewind={undefined}
        />
      </div>
    );
    const turnOf = (id: string) => document.querySelector(`[data-turn="${id}"]`);
    /** Where each turn is; a row is 40px tall, and the log 600px. */
    const at = (tops: Record<string, [number, number]>) =>
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const [top, bottom] = tops[(this as HTMLElement).dataset.turn ?? ""] ?? [
          0,
          this.matches(".kd-fold") ? 40 : 600,
        ];
        return new DOMRect(0, top, 100, bottom - top);
      });

    it("is the finished turn, closing to its row over the log, and the new one rising with its edge", () => {
      at({ a: [-200, 500], b: [40, 90] });
      const { container, rerender } = render(chat(0, you("a", "Go")));
      const old = turnOf("a");
      moved = [];
      rerender(chat(1, you("a", "Go"), you("b", "Next")));
      frame();
      const ghost = container.querySelector<HTMLElement>("[data-leaving]");
      expect(ghost?.firstChild).toBe(old);
      expect([ghost?.inert, ghost?.hasAttribute("aria-live")]).toEqual([true, false]);
      expect(moved.slice(0, 2)).toEqual([old, turnOf("b")]);
      end[0]?.();
      expect(container.querySelector("[data-leaving]")).toBeNull();
    });

    it("goes on when a card starts to wait, and is nothing in a chat that is gone", () => {
      at({ a: [-200, 500], b: [40, 90] });
      const { container, rerender, unmount } = render(chat(0, you("a", "Go")));
      rerender(chat(1, you("a", "Go"), you("b", "Next")));
      frame();
      const column = container.querySelector(".kd-column");
      if (!column) throw new Error("No column");
      const slot = column.appendChild(document.createElement("div"));
      slideOut(slot);
      expect(column.querySelector(".kd-chat[data-leaving]")).toBeTruthy();
      unmount();
      const gone = render(chat(0, you("a", "Go")));
      gone.rerender(chat(1, you("a", "Go"), you("b", "Next")));
      gone.unmount();
      moved = [];
      frame();
      expect(moved).toEqual([]);
    });

    it("is nothing for an older turn that folds later, once its subagent is done", () => {
      at({ a: [-200, 500], b: [40, 80], c: [80, 140] });
      const agent = { id: "s", toolUseId: "agent", steps: [], startedAt: 0 } as unknown as SubagentInfo;
      const asked = {
        id: "a1",
        role: "assistant",
        parts: [{ type: "tool-call", id: "agent", name: "Agent", arguments: "{}", state: "input-complete" }],
      } as unknown as UIMessage;
      const within = (status: SubagentInfo["status"], sent: number, ...more: UIMessage[]) => (
        <AgentsContext.Provider
          value={{ list: [{ ...agent, status }], asking: new Map(), stop: undefined, open: () => undefined }}
        >
          {chat(sent, you("a", "Go"), asked, ...more)}
        </AgentsContext.Provider>
      );
      const [b, c] = [you("b", "Next"), you("c", "Last")];
      const { rerender } = render(within("running", 0));
      rerender(within("running", 1, b));
      rerender(within("running", 2, b, c));
      frame();
      expect(turnOf("a")).toBeTruthy();
      moved = [];
      rerender(within("completed", 2, b, c));
      frame();
      expect(turnOf("a")).toBeNull();
      expect(moved).toEqual([]);
    });

    it("is nothing when the finished turn was out of view, or with reduced motion", () => {
      at({ a: [-700, -100], b: [40, 90] });
      const { container, rerender } = render(chat(0, you("a", "Go")));
      moved = [];
      rerender(chat(1, you("a", "Go"), you("b", "Next")));
      frame();
      expect([container.querySelector("[data-leaving]"), moved]).toEqual([null, []]);
      cleanup();
      at({ a: [-200, 500], b: [40, 90] });
      vi.stubGlobal("matchMedia", windowOf(false));
      render(chat(0, you("a", "Go"))).rerender(chat(1, you("a", "Go"), you("b", "Next")));
      frame();
      expect([container.querySelector("[data-leaving]"), moved]).toEqual([null, []]);
    });
  });
});
