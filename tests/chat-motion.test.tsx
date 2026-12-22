// @vitest-environment jsdom
import type { ApprovalCard } from "@moonvane/core/protocol";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  const animate = Element.prototype.animate;

  beforeEach(() => {
    moved = [];
    end = [];
    Element.prototype.animate = function (this: Element) {
      moved.push(this);
      const move = { onfinish: () => undefined };
      end.push(() => move.onfinish());
      return move as unknown as Animation;
    };
    vi.stubGlobal("matchMedia", windowOf(true));
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
  });
  afterEach(() => {
    cleanup();
    Element.prototype.animate = animate;
    vi.unstubAllGlobals();
  });

  const receipt = (group: Group, live = true, waiting = false) => (
    <div data-waiting={waiting ? "" : undefined}>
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
    rerender(receipt(ran("Running 2", row("npm test"), row("npm run lint")), false));
    expect(moved).toEqual([]);
  });

  it("is nothing in a turn that is over, while a card waits, or with reduced motion", () => {
    render(receipt(ran("Ran 1 command", row("a")), false));
    render(receipt(ran("Ran 1 command", row("a")), true, true));
    vi.stubGlobal("matchMedia", windowOf(false));
    render(receipt(ran("Ran 1 command", row("a"))));
    expect(moved).toEqual([]);
  });

  const band = (cards: ApprovalCard[]) => (
    <div>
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
    const leaving = moved[1] as HTMLElement;
    expect(leaving).not.toBe(slot);
    expect(leaving.textContent).toContain("npm test");
    expect([leaving.inert, leaving.hasAttribute("aria-live")]).toEqual([true, false]);
    expect(slot?.textContent).toBe("");
    end[1]?.();
    expect(container.querySelectorAll(".kd-band-slot")).toHaveLength(1);
  });

  it("leaves no copy of the band behind with reduced motion", () => {
    vi.stubGlobal("matchMedia", windowOf(false));
    const { container, rerender } = render(band([card]));
    rerender(band([]));
    expect(container.textContent).toBe("");
    expect(moved).toEqual([]);
  });
});
