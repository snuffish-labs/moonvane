// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paletteItems } from "../../../src/renderer/palette/items.js";
import { useSessionDrag } from "../../../src/renderer/window/drag.js";
import {
  clock,
  KEPT_MESSAGES,
  NEWS_STANDS,
  remember,
  type StatusMessage,
  useStatusMessages,
} from "../../../src/renderer/window/messages.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import { Window as Bare } from "../../../src/renderer/window/Window.js";
import { DEFAULT_SETTINGS, vimOf } from "../../../src/shared/settings.js";
import { groupsWith } from "../../helpers/groups.js";
import "../../helpers/setup-ui-sdk.js";
import { routeTo } from "../../helpers/routes.js";
import { rowActions } from "../../helpers/row-actions.js";

afterEach(cleanup);

const at = (h: number, m: number, s: number) => new Date(2026, 11, 16, h, m, s).getTime();

const said: StatusMessage[] = [
  { text: "Feedback saved and filed as issue #335.", at: at(20, 3, 5) },
  { text: "Archived kladler. History (⌘H) can reopen it.", at: at(19, 58, 0) },
];

const NO_GROUPS = groupsWith();

/** The window with the real drag of sessions, as main.tsx gives it. */
function Window(props: Omit<Parameters<typeof Bare>[0], "drag" | "order" | "groups">) {
  return (
    <Bare
      {...props}
      order={useRowOrder(
        props.rows,
        { on: false, row: null },
        vi.fn(async () => true),
        null,
        NO_GROUPS,
      )}
      groups={NO_GROUPS}
      drag={useSessionDrag(vi.fn())}
    />
  );
}

function win(messages: readonly StatusMessage[] = said) {
  render(
    <Window
      pullsCrumb={null}
      zen={null}
      mac
      rows={[]}
      waiting={0}
      pulls={0}
      work={0}
      workStatus=""
      workCrumb={null}
      pullsStatus={null}
      go={vi.fn()}
      onNext={vi.fn()}
      onWay={() => false}
      ways={{ back: false, forward: false }}
      onSideButton={() => () => undefined}
      onNew={vi.fn()}
      onLibrary={vi.fn()}
      onShortcuts={vi.fn()}
      onPalette={vi.fn()}
      onRename={vi.fn()}
      onMarkDone={vi.fn()}
      onArchive={vi.fn()}
      onHandOff={vi.fn()}
      onPanes={vi.fn()}
      rowActions={rowActions()}
      route={routeTo({ view: "home" })}
      behind={routeTo({ view: "home" })}
      meters={null}
      setup={null}
      scheduled={null}
      newerBuild={null}
      banner={null}
      onPick={vi.fn()}
      onTheme={vi.fn()}
      onZoom={vi.fn()}
      onSettings={vi.fn()}
      onTour={vi.fn()}
      onSetup={vi.fn()}
      tourCrumb=""
      clear={{ count: () => 0, open: () => undefined }}
      onFeedback={vi.fn()}
      onDropFolder={vi.fn()}
      notice={messages[0]?.text ?? null}
      onNotice={vi.fn()}
      vim={vimOf(DEFAULT_SETTINGS)}
      messages={messages}
    >
      <p>stage</p>
    </Window>,
  );
}

const list = () => screen.queryByRole("dialog", { name: "Earlier messages" });
const rows = () =>
  within(list() as HTMLElement)
    .getAllByRole("listitem")
    .map((r) => r.textContent);
const statusWords = () => within(screen.getByRole("contentinfo")).getByTitle("Earlier messages");

describe("the status bar's earlier messages", () => {
  it("keeps every message said, newest first, while clearing the bar keeps them", () => {
    const { result } = renderHook(() => useStatusMessages());
    act(() => result.current[1]("Couldn't open Settings"));
    act(() => result.current[1](null));
    act(() => result.current[1]("Archived kladler"));
    const [current, , earlier] = result.current;
    expect([current, earlier.map((m) => m.text)]).toEqual([
      "Archived kladler",
      ["Archived kladler", "Couldn't open Settings"],
    ]);
  });

  describe("news", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const bar = () => {
      const { result } = renderHook(() => useStatusMessages());
      return {
        says: () => result.current[0],
        say: (said: Parameters<(typeof result.current)[1]>[0]) => act(() => result.current[1](said)),
        listed: () => result.current[2].map((m) => m.text),
        wait: (ms: number) => act(() => void vi.advanceTimersByTime(ms)),
      };
    };

    it("leaves the bar after 10 seconds, and stays in the list", () => {
      const { says, say, listed, wait } = bar();
      say({ news: "Archived kladler" });
      wait(NEWS_STANDS - 1);
      expect(says()).toBe("Archived kladler");
      wait(1);
      expect([NEWS_STANDS, says(), listed()]).toEqual([10_000, null, ["Archived kladler"]]);
    });

    it("has its own 10 seconds when it comes after other news, also with the same words", () => {
      const { says, say, wait } = bar();
      say({ news: "No pane that way" });
      wait(NEWS_STANDS - 1);
      say({ news: "No pane that way" });
      wait(NEWS_STANDS - 1);
      expect(says()).toBe("No pane that way");
      wait(1);
      expect(says()).toBeNull();
    });

    it("never takes an error or what is still going on with it", () => {
      const { says, say, wait } = bar();
      say({ news: "Archived kladler" });
      say("Couldn't archive !1482: the disk is full");
      wait(3_600_000);
      expect(says()).toBe("Couldn't archive !1482: the disk is full");
    });
  });

  it("clears what is over only while the bar still says it", () => {
    const { result } = renderHook(() => useStatusMessages());
    act(() => result.current[1]("Reading #12…"));
    act(() => result.current[1]({ over: "Reading #12…" }));
    expect(result.current[0]).toBeNull();
    act(() => result.current[1]("Couldn't open Settings"));
    act(() => result.current[1]({ over: "Reading #12…" }));
    expect(result.current[0]).toBe("Couldn't open Settings");
    expect(result.current[2]).toHaveLength(2);
  });

  it(`keeps the last ${KEPT_MESSAGES}, letting the oldest go`, () => {
    let kept: StatusMessage[] = [];
    for (let i = 0; i <= KEPT_MESSAGES; i++) kept = remember(kept, `message ${i}`, i);
    expect([kept.length, kept[0]?.text, kept.at(-1)?.text]).toEqual([
      KEPT_MESSAGES,
      `message ${KEPT_MESSAGES}`,
      "message 1",
    ]);
  });

  it("opens from a click on the status bar, newest first with their time, and closes on Esc", () => {
    win();
    fireEvent.click(statusWords());
    expect(rows()).toEqual([
      "20:03:05Feedback saved and filed as issue #335.",
      "19:58:00Archived kladler. History (⌘H) can reopen it.",
    ]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(list()).toBeNull();
  });

  it("closes on a second click on the status bar, or a click outside it", () => {
    win();
    fireEvent.click(statusWords());
    fireEvent.pointerDown(statusWords());
    fireEvent.click(statusWords());
    expect(list()).toBeNull();
    fireEvent.click(statusWords());
    fireEvent.pointerDown(screen.getByText("stage"));
    expect(list()).toBeNull();
  });

  it("opens on Space e and on :messages", () => {
    win();
    const main = screen.getByRole("main");
    fireEvent.keyDown(main, { key: " " });
    fireEvent.keyDown(main, { key: "e" });
    expect(list()).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(main, { key: ":" });
    const line = screen.getByRole("combobox", { name: "Command" });
    fireEvent.change(line, { target: { value: "messages" } });
    fireEvent.keyDown(line, { key: "Enter" });
    expect(list()).not.toBeNull();
  });

  it("opens from the palette's Show earlier messages", () => {
    win();
    const items = paletteItems({
      mac: true,
      queue: [],
      sessions: [],
      numbered: [],
      visited: [],
      records: [],
      inbox: { state: "signed-out" },
      work: { state: "signed-out" },
      openItem: vi.fn(),
      startItem: vi.fn(),
      openPull: vi.fn(),
      startPull: vi.fn(),
      session: null,
      reviewable: false,
      sessionName: () => "",
      openCard: vi.fn(),
      go: vi.fn(),
      maximize: vi.fn(),
      reopen: vi.fn(),
      openDecision: vi.fn(),
      newSession: vi.fn(),
      clear: vi.fn(),
      next: vi.fn(),
      step: vi.fn(),
      review: vi.fn(),
      app: vi.fn(),
      templates: vi.fn(),
      shell: vi.fn(),
      shortcuts: vi.fn(),
      feedback: vi.fn(),
      theme: vi.fn(),
      zoom: vi.fn(),
      settings: vi.fn(),
      tour: vi.fn(),
      setup: vi.fn(),
      vimKeys: true,
    });
    act(() => items.find((i) => i.label === "Show earlier messages")?.run());
    expect(list()).not.toBeNull();
  });

  it("says so when nothing has been said yet", () => {
    win([]);
    fireEvent.click(statusWords());
    expect((list() as HTMLElement).textContent).toBe("No messages yet. What the status bar says lands here.");
  });

  it("writes a time as hours, minutes and seconds", () => {
    expect(clock(at(9, 4, 7))).toBe("09:04:07");
  });
});
