// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { csvHome } from "../../../src/renderer/example/cloud-csv-data.js";
import { narrowTo } from "../../../src/renderer/places/narrowed.js";
import { type Block, byProject, said } from "../../../src/renderer/window/blocks.js";
import type { Groups } from "../../../src/renderer/window/groups.js";
import { STILL_MS, useRowOrder } from "../../../src/renderer/window/row-order.js";
import { atOf, oneRowEach, underCloud, workspaceRows } from "../../../src/renderer/window/sessions.js";
import { ViewMenu } from "../../../src/renderer/window/ViewMenu.js";
import type { SessionEntry, WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import type { Place } from "../../../src/shared/place.js";
import { counter, join, move, sync } from "../../../src/shared/workspaces.js";
import { groupsWith } from "../../helpers/groups.js";
import "../../helpers/setup-ui-sdk.js";

const NO_GROUPS = groupsWith();
const NOW = Date.now();
/** A session where something last happened `later` ms from now, so one with more is the more recent. */
const entry = (id: string, later: number): SessionEntry => ({
  id,
  name: id,
  ring: "idle",
  status: "Idle",
  age: "now",
  path: "~/p",
  activeAt: NOW + later,
});

/** The list as words: "a api( b feature( c d ) )". */
const told = (blocks: readonly Block[]): string =>
  blocks
    .map((b) => (b.parts ? `${b.heading?.name || b.id}( ${told(b.parts)} )` : b.rows.map((r) => r.focus.id).join(" ")))
    .join(" ");

/** Each block that can be moved, with its heading or its session's id. */
const movable = (blocks: readonly Block[]): (readonly [string, string])[] =>
  blocks.flatMap((b) => [
    [b.id, b.heading?.name ?? b.rows[0]?.focus.id ?? ""] as const,
    ...(b.parts ? movable(b.parts) : b.rows.slice(1).map((r) => [r.id, r.focus.id] as const)),
  ]);

interface ListProps {
  rows: readonly WorkspaceEntry[];
  /** Whether a session is dragged, as a slide-out's member is, or which workspace, by its row. */
  dragged?: boolean;
  row?: string | null;
  place?: (ids: string[]) => Promise<boolean>;
  /** The session that is open. */
  open?: string | null;
  groups?: Groups;
}
function List({
  rows,
  dragged = false,
  row = null,
  place = async () => true,
  open = null,
  groups = NO_GROUPS,
}: ListProps) {
  const order = useRowOrder(rows, { on: dragged || row !== null, row }, place, open, groups);
  return (
    <>
      <ViewMenu {...order} clear={{ count: () => 0, open: () => undefined }} />
      <button type="button" onClick={() => order.onHints(true)}>
        hints
      </button>
      <button type="button" onClick={order.onStep}>
        step
      </button>
      <button type="button" onClick={() => order.onPin(true)}>
        pin
      </button>
      <div data-testid="list" {...order.hold}>
        {order.rows.map((r) => (
          <button type="button" key={r.id} data-row={r.id}>
            {r.focus.id}
          </button>
        ))}
      </div>
      <output>{told(order.blocks)}</output>
      <p data-testid="listed">{order.listed.map((r) => r.focus.id).join(" ")}</p>
      {order.blocks
        .filter((b) => b.heading)
        .map(({ id, heading }) => (
          <button type="button" key={id} onClick={() => order.onFold(id, !order.folded.has(id))}>
            {`turn ${heading?.name || id}`}
          </button>
        ))}
      {movable(order.blocks).map(([id, name]) => {
        const nudge = order.nudge(id);
        return (["up", "down"] as const).map((way) => (
          <button type="button" key={id + way} disabled={!nudge?.[way]} onClick={() => nudge?.[way]?.()}>
            {`${way} ${name}`}
          </button>
        ));
      })}
    </>
  );
}

/** The list by its sessions, which a coordinator's row lists too. */
const listedIn = (blocks: readonly Block[]) =>
  blocks.flatMap((b) => b.rows.flatMap((r) => r.sessions.map((s) => s.id))).join(" ");
function Led({ rows, open = null }: { rows: readonly WorkspaceEntry[]; open?: string | null }) {
  const order = useRowOrder(rows, { on: false, row: null }, async () => true, open, NO_GROUPS);
  return (
    <>
      <ViewMenu {...order} clear={{ count: () => 0, open: () => undefined }} />
      <div data-testid="list" {...order.hold} />
      <output>{listedIn(order.blocks)}</output>
      <p data-testid="whole">{order.rows.flatMap((r) => r.sessions.map((s) => s.id)).join(" ")}</p>
    </>
  );
}

const list = () => screen.getByTestId("list");
const shown = () => [...list().children].map((c) => c.textContent).join(" ");

function pick(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "List view" }));
  // What shows has its count after its name.
  fireEvent.click(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
}

const before = oneRowEach([entry("a", 1), entry("b", 3), entry("c", 2)]);
const after = oneRowEach([entry("a", 9), entry("b", 3), entry("c", 2)]);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the workspaces' order", () => {
  it("is yours until you pick Recent activity, which is kept for the next start", () => {
    render(<List rows={before} />);
    expect(shown()).toBe("a b c");
    pick("Recent activity");
    expect(shown()).toBe("b c a");
    cleanup();
    render(<List rows={before} />);
    expect(shown()).toBe("b c a");
    pick("Your order");
    expect(shown()).toBe("a b c");
  });

  describe("with only some to show", () => {
    const works: SessionEntry = { ...entry("works", 1), ring: "working" };
    const asks: SessionEntry = { ...entry("asks", 2), ring: "waiting" };
    const edits: SessionEntry = { ...entry("edits", 3), workLeft: { files: 0, commits: 2 } };
    const unread: SessionEntry = { ...entry("unread", 3), workLeft: null };
    const idle: SessionEntry = { ...entry("idle", 4), workLeft: { files: 0, commits: 0 } };
    const rows = oneRowEach([works, idle, edits, asks, unread]);
    const told = () => screen.getByRole("status").textContent;

    it("lists those and what needs you, and all again with ⌫", () => {
      render(<List rows={rows} />);
      expect(told()).toBe("asks works idle edits unread");
      pick("Working");
      expect(told()).toBe("asks works");
      pick("Unsent changes");
      expect(told()).toBe("asks edits unread");
      pick("Needs you");
      expect(told()).toBe("asks");
      fireEvent.click(screen.getByRole("button", { name: "List view" }));
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Backspace" });
      expect(told()).toBe("asks works idle edits unread");
    });

    it("says in the menu how many each choice is for, and marks its button while some are left out", () => {
      render(<List rows={rows} />);
      const button = screen.getByRole("button", { name: "List view" });
      fireEvent.click(button);
      const choices = screen.getAllByRole("menuitemradio").slice(-4);
      expect(choices.map((c) => c.textContent)).toEqual(["All5", "Needs you1", "Working1", "Unsent changes2"]);
      expect(button.hasAttribute("data-changed")).toBe(false);
      fireEvent.click(screen.getByRole("menuitemradio", { name: /^Working/ }));
      expect(button.hasAttribute("data-changed")).toBe(true);
    });

    it("keeps the one you have open, and the others too while you reach for one", () => {
      const { rerender } = render(<List rows={rows} open="works" />);
      pick("Working");
      const over = oneRowEach([{ ...works, ring: "idle" }, idle, edits, asks, unread]);
      rerender(<List rows={over} open="works" />);
      expect(told()).toBe("asks works");
      fireEvent.pointerMove(list());
      rerender(<List rows={over} />);
      expect(told()).toBe("asks works");
      fireEvent.pointerLeave(list());
      expect(told()).toBe("asks");
    });

    it("keeps the heading of a branch while one session on it is listed, and moves a row among those listed", () => {
      const at = { repository: { id: "api", name: "api" }, folder: "/api", branch: "dates" };
      const place = vi.fn(async () => true);
      const on = [works, edits, { ...works, id: "more", name: "more", at: { ...at, branch: "other" } }, idle];
      render(<List rows={oneRowEach(on.map((s) => ({ at, ...s })))} place={place} />);
      pick("Project");
      pick("Working");
      expect(told()).toBe("api( dates( works ) more )");
      fireEvent.click(screen.getByRole("button", { name: "down dates" }));
      expect(told()).toBe("api( more dates( works ) )");
      expect(place).toHaveBeenCalledTimes(1);
    });

    it("moves a heading with those of its own that are left out, and a row past the ones between", async () => {
      const on = (id: string, repository: string, ring: SessionEntry["ring"] = "working") => ({
        ...{ ...entry(id, 1), ring },
        at: { repository: { id: repository, name: repository }, folder: `/${repository}` },
      });
      const rows = oneRowEach([
        on("a1", "a", "idle"),
        on("a2", "a"),
        on("b1", "b"),
        on("b2", "b", "idle"),
        on("b3", "b"),
      ]);
      const ids = new Map(rows.map((r) => [r.id, r.focus.id]));
      const place = vi.fn(async (_: string[]) => true);
      render(<List rows={rows} place={place} />);
      const asked = () => place.mock.lastCall?.[0].map((id) => ids.get(id)).join(" ");
      pick("Working");
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "down b1" })));
      expect(asked()).toBe("a1 a2 b2 b3 b1");
      pick("Project");
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "down a" })));
      expect(asked()).toBe("b1 b2 b3 a1 a2");
    });

    it("counts what never went out of a session whose pull request ended", () => {
      render(<List rows={oneRowEach([{ ...idle, unsent: true }, works])} />);
      pick("Unsent changes");
      expect(told()).toBe("idle");
    });

    it("is kept for the next start", () => {
      render(<List rows={rows} />);
      pick("Working");
      cleanup();
      render(<List rows={rows} />);
      expect(told()).toBe("asks works");
    });

    describe("under a coordinator", () => {
      const lead: SessionEntry = { ...entry("lead", 5), coordinator: true, ring: "working" };
      const led = (...its: SessionEntry[]) =>
        oneRowEach([lead]).map((r) => ({
          ...r,
          sessions: [lead, ...its.map((s) => ({ ...s, startedBy: "lead" }))],
        }));

      it("lists only the sessions the choice is for, what needs you and the open one, under its own row", () => {
        const { rerender } = render(<Led rows={led(works, idle, edits, unread)} />);
        expect(told()).toBe("lead works idle edits unread");
        pick("Unsent changes");
        expect(told()).toBe("lead edits unread");
        expect(screen.getByTestId("whole").textContent).toBe("lead works idle edits unread");
        rerender(<Led rows={led(works, idle, edits, unread)} open="idle" />);
        expect(told()).toBe("lead idle edits unread");
        rerender(<Led rows={led(works, asks, idle, edits)} />);
        expect(told()).toBe("lead asks edits");
      });

      it("keeps the session that a listed one was started from", () => {
        const [row] = led(works, idle, edits);
        const under = row?.sessions.map((s) => (s.id === "edits" ? { ...s, startedBy: "idle" } : s)) ?? [];
        render(<Led rows={row ? [{ ...row, sessions: under }] : []} />);
        pick("Unsent changes");
        expect(told()).toBe("lead idle edits");
      });

      it("keeps one that leaves the choice while you reach for a row", () => {
        const { rerender } = render(<Led rows={led(works, edits)} />);
        pick("Unsent changes");
        fireEvent.pointerMove(list());
        rerender(<Led rows={led(works, { ...edits, workLeft: { files: 0, commits: 0 } }, unread)} />);
        expect(told()).toBe("lead edits unread");
        fireEvent.pointerLeave(list());
        expect(told()).toBe("lead unread");
      });
    });

    it("still gives the window every workspace", () => {
      render(<List rows={rows} />);
      pick("Needs you");
      expect(shown()).toBe("asks works idle edits unread");
    });
  });

  describe("with those idle for a day folded away", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const old = Date.now() - DAY - 1000;
    const quiet = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({
      ...entry(id, 0),
      activeAt: old,
      ...more,
    });
    const told = () => screen.getByRole("status").textContent;

    it("folds only what has nothing going on and nothing of its own", () => {
      const rows = oneRowEach([
        quiet("idle"),
        quiet("done", { ring: "done" }),
        quiet("resumes", { starting: true }),
        quiet("today", { activeAt: old + 60_000 }),
        quiet("unknown", { activeAt: 0 }),
        quiet("asks", { asks: true }),
        quiet("works", { ring: "working" }),
        quiet("failed", { ring: "error" }),
        quiet("crashed", { failed: true }),
        quiet("ended", { unsent: true }),
        quiet("edits", { workLeft: { files: 1, commits: 0 } }),
        quiet("unread", { workLeft: null }),
        quiet("open"),
        quiet("pinned"),
      ]).map((r) => (r.focus.id === "pinned" ? { ...r, pinned: 1 } : r));
      render(<List rows={rows} open="open" />);
      expect(told()).toBe(
        "pinned asks today unknown works failed crashed ended edits unread open idle( idle done resumes )",
      );
    });

    it("takes them out of their projects, and leaves them there when you turn it off, which ⌫ undoes", () => {
      const at = { repository: { id: "api", name: "api" }, folder: "/api" };
      render(<List rows={oneRowEach([quiet("old", { at }), { ...entry("new", 0), at }])} />);
      pick("Project");
      expect(told()).toBe("api( new ) idle( old )");
      fireEvent.click(screen.getByRole("button", { name: "List view" }));
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Fold away idle for a day" }));
      expect(told()).toBe("api( old new )");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Backspace" });
      expect(told()).toBe("new idle( old )");
    });

    it("moves a project with its idle ones, so that one coming back leaves it where you put it", async () => {
      const on = (id: string) => ({ repository: { id, name: id }, folder: `/${id}` });
      const rows = oneRowEach([
        quiet("a1", { at: on("a") }),
        { ...entry("a2", 0), at: on("a") },
        { ...entry("b1", 0), at: on("b") },
      ]);
      const place = vi.fn(async (_: string[]) => true);
      render(<List rows={rows} place={place} />);
      pick("Project");
      expect(told()).toBe("a( a2 ) b( b1 ) idle( a1 )");
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "down a" })));
      expect(place).toHaveBeenLastCalledWith([rows[2]?.id, rows[1]?.id, rows[0]?.id]);
      // Moving the other over it is the same.
      cleanup();
      render(<List rows={rows} place={place} />);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "up b" })));
      expect(place).toHaveBeenLastCalledWith([rows[2]?.id, rows[1]?.id, rows[0]?.id]);
    });

    it("folds one as the time passes, but not while you reach for a row", () => {
      vi.useFakeTimers();
      const rows = () => oneRowEach([quiet("a", { activeAt: old + 60_000 }), entry("b", 0)]);
      const { rerender } = render(<List rows={rows()} />);
      fireEvent.pointerMove(list());
      vi.setSystemTime(Date.now() + 120_000);
      rerender(<List rows={rows()} />);
      expect(told()).toBe("a b");
      fireEvent.pointerLeave(list());
      expect(told()).toBe("b idle( a )");
      // A turn that starts in it takes it out.
      rerender(<List rows={oneRowEach([{ ...entry("a", 0), ring: "working" }, entry("b", 0)])} />);
      expect(told()).toBe("a b");
    });
  });

  describe("while the title bar picks one place", () => {
    const on = (id: string, repository: string, more: Partial<SessionEntry> = {}) => ({
      ...{ ...entry(id, 0), ...more },
      at: { repository: { id: repository, name: repository.split("/").at(-1) ?? "" }, folder: `/${repository}` },
    });
    const AZURE = "dev.azure.com/contoso/shop";
    const rows = oneRowEach([
      on("api", `${AZURE}/api`),
      on("web", `${AZURE}/web`),
      on("notes", "/home/me/notes"),
      // A review from before its project was kept.
      on("review", "dev.azure.com/contoso/1f0c"),
      on("site", "dev.azure.com/contoso/shop-site/site"),
      on("asks", "/home/me/notes", { asks: true }),
      entry("starts", 0),
    ]);
    const keyed = () => screen.getByTestId("listed").textContent;
    const turn = (name: string) => fireEvent.click(screen.getByRole("button", { name: `turn ${name}` }));
    const narrow = (place: Place | null) => act(() => narrowTo(place));

    it("folds the projects elsewhere to their headings, and hides nothing that waits or has no place", () => {
      render(<List rows={rows} />);
      pick("Project");
      narrow({ id: AZURE, name: "shop" });
      expect(screen.getByRole("status").textContent).toBe(
        "asks starts api( api ) web( web ) notes( notes ) 1f0c( review ) site( site )",
      );
      expect(keyed()).toBe("asks starts api web review");
    });

    it("lets you open and fold them meanwhile, and has your own folds back everywhere", () => {
      render(<List rows={rows} />);
      pick("Project");
      turn("api");
      expect(keyed()).toBe("asks starts web notes review site");
      narrow({ id: AZURE, name: "shop" });
      turn("notes");
      turn("web");
      expect(keyed()).toBe("asks starts api notes review");
      narrow(null);
      expect(keyed()).toBe("asks starts web notes review site");
      narrow({ id: AZURE, name: "shop" });
      expect(keyed()).toBe("asks starts api web review");
    });

    it("leaves a list without headings as it is", () => {
      render(<List rows={rows} />);
      narrow({ id: AZURE, name: "shop" });
      expect(keyed()).toBe("asks api web notes review site starts");
    });
  });

  it("counts a workspace as its most recently active session", () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const id = counter();
    const two = sync([], ["a", "b", "c"], id);
    const group = move(two, "c", { pane: two[0]?.root.id ?? "", zone: "centre" }, id);
    render(<List rows={workspaceRows(group, [entry("a", 1), entry("b", 2), entry("c", 3)])} />);
    expect(shown()).toBe("c b");
  });

  it("keeps a session right after the cloud session it goes on from, and moves the two as one", () => {
    const rows = (waits: boolean) => {
      const here = { ...entry("b", 9), ring: waits ? ("waiting" as const) : ("idle" as const) };
      const [cloud, linter, a, b] = oneRowEach([entry("csv", 1), entry("lint", 5), entry("a", 7), here]);
      if (!cloud || !linter || !a || !b) throw new Error("four rows");
      return [linter, cloud, a, { ...b, under: { row: cloud.id, name: "On this computer" } }];
    };
    const { rerender } = render(<List rows={rows(false)} />);
    expect(shown()).toBe("lint csv b a");
    rerender(<List rows={rows(true)} />);
    expect(shown()).toBe("csv b lint a");
    rerender(<List rows={rows(false)} />);
    pick("Recent activity");
    expect(shown()).toBe("csv b a lint");
    // It comes while you reach for a row.
    cleanup();
    localStorage.clear();
    const { rerender: again } = render(<List rows={rows(false).slice(0, 3)} />);
    fireEvent.pointerMove(list());
    again(<List rows={rows(false)} />);
    expect(shown()).toBe("lint csv b a");
  });

  it("counts a turn in a plan's earlier phase as the plan's", () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    render(<List rows={oneRowEach([entry("a", 2), { ...entry("b", 1), earlierPhases: [entry("b0", 3)] }])} />);
    expect(shown()).toBe("b a");
  });

  it("puts the pinned first as you pinned them, then what needs you, then the rest, in either order", () => {
    const waits = { ...entry("d", 0), ring: "waiting" as const };
    const rows = oneRowEach([entry("a", 1), entry("b", 3), entry("c", 2), waits, { ...waits, id: "e" }]);
    const pins: Record<string, number> = { e: 2, a: 1 };
    const pinned = rows.map((r) => {
      const at = pins[r.focus.id];
      return at === undefined ? r : { ...r, pinned: at };
    });
    render(<List rows={pinned} />);
    expect(shown()).toBe("a e d b c");
    pick("Recent activity");
    expect(shown()).toBe("a e d b c");
    cleanup();
    render(<List rows={rows} />);
    expect(shown()).toBe("d e b c a");
  });

  it("lifts a plan whose earlier phase waits for you", () => {
    const waits = { ...entry("b0", 0), ring: "waiting" as const };
    render(<List rows={oneRowEach([entry("a", 1), { ...entry("b", 1), earlierPhases: [waits] }])} />);
    expect(shown()).toBe("b a");
  });

  it("lifts a workspace where Claude asks you something in the chat", () => {
    render(<List rows={oneRowEach([entry("a", 1), { ...entry("b", 1), asks: true }])} />);
    expect(shown()).toBe("b a");
  });

  it("holds still when a pinned row goes while the pointer moves over the list", () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const pinned = (rows: WorkspaceEntry[]) => rows.map((r) => (r.focus.id === "c" ? { ...r, pinned: 1 } : r));
    const { rerender } = render(<List rows={pinned(before)} />);
    expect(shown()).toBe("c b a");
    fireEvent.pointerMove(list());
    rerender(<List rows={after.filter((r) => r.focus.id !== "c")} />);
    expect(shown()).toBe("b a");
  });

  it("moves a row you pin at once, though the pointer is over the list", () => {
    const { rerender } = render(<List rows={before} />);
    const pinned = before.map((r) => (r.focus.id === "c" ? { ...r, pinned: 1 } : r));
    fireEvent.pointerMove(list());
    // A plan's next phase, which gets its pin by itself, waits.
    rerender(<List rows={pinned} />);
    expect(shown()).toBe("a b c");
    rerender(<List rows={before} />);
    fireEvent.click(screen.getByRole("button", { name: "pin" }));
    rerender(<List rows={pinned} />);
    expect(shown()).toBe("c a b");
  });

  it("holds still while hints label the rows", () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const { rerender } = render(<List rows={before} />);
    fireEvent.click(screen.getByRole("button", { name: "hints" }));
    rerender(<List rows={after} />);
    expect(shown()).toBe("b c a");
  });

  it("holds still while the pointer moves over the list, and moves once it rests or leaves", () => {
    vi.useFakeTimers();
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const { rerender } = render(<List rows={before} />);
    fireEvent.pointerMove(list());
    rerender(<List rows={after} />);
    expect(shown()).toBe("b c a");
    // One that starts meanwhile comes last.
    rerender(<List rows={oneRowEach([entry("a", 9), entry("b", 3), entry("c", 2), entry("d", 10)])} />);
    expect(shown()).toBe("b c a d");
    act(() => void vi.advanceTimersByTime(STILL_MS));
    expect(shown()).toBe("d a b c");
    fireEvent.pointerMove(list());
    rerender(<List rows={before} />);
    expect(shown()).toBe("a b c");
    fireEvent.pointerLeave(list());
    expect(shown()).toBe("b c a");
  });

  it("holds still for a while after a key stepped to the session above or below", () => {
    vi.useFakeTimers();
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const { rerender } = render(<List rows={before} />);
    fireEvent.click(screen.getByRole("button", { name: "step" }));
    rerender(<List rows={after} />);
    expect(shown()).toBe("b c a");
    act(() => void vi.advanceTimersByTime(STILL_MS));
    expect(shown()).toBe("a b c");
  });

  it("holds still while the keyboard walks the list or a session is dragged", () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const { rerender } = render(<List rows={before} />);
    const row = screen.getByRole("button", { name: "b" });
    vi.spyOn(row, "matches").mockReturnValue(true);
    fireEvent.focus(row);
    rerender(<List rows={after} />);
    expect(shown()).toBe("b c a");
    fireEvent.blur(row);
    expect(shown()).toBe("a b c");
    // Archived with the focus on it, it goes without a blur.
    fireEvent.focus(row);
    rerender(<List rows={after.filter((r) => r.focus.id !== "b")} />);
    rerender(<List rows={oneRowEach([entry("a", 1), entry("c", 2)])} />);
    expect(shown()).toBe("c a");
    rerender(<List rows={after} />);
    rerender(<List rows={after} dragged />);
    rerender(<List rows={before} dragged />);
    expect(shown()).toBe("a b c");
    rerender(<List rows={before} />);
    expect(shown()).toBe("b c a");
  });
});

/** A list that notes the order of every render, so a test sees one that is drawn only for a moment. */
function Watched({ row, drawn }: { row: string | null; drawn: string[] }) {
  const order = useRowOrder(before, { on: row !== null, row }, async () => true, null, NO_GROUPS);
  drawn.push(order.rows.map((r) => r.focus.id).join(" "));
  return (
    <div data-testid="list" {...order.hold}>
      {order.rows.map((r) => (
        <p key={r.id} data-row={r.id} />
      ))}
    </div>
  );
}

describe("dragging a workspace up or down", () => {
  const HIGH = 40;
  /** The pointer over the list, `y` down it; each row is 40 high, in the order the rows are in now. */
  function at(type: "dragOver" | "drop", y: number) {
    const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, [...list().children].indexOf(this) * HIGH, 200, HIGH);
    });
    const e = createEvent[type](list(), { dataTransfer: { dropEffect: "" } });
    Object.defineProperty(e, "clientY", { value: y });
    const passed = fireEvent(list(), e);
    boxes.mockRestore();
    return !passed;
  }
  const waits = (e: SessionEntry): SessionEntry => ({ ...e, ring: "waiting" });

  it("makes room where the row would land, and puts it back when the pointer leaves", () => {
    const place = vi.fn(async () => true);
    render(<List rows={before} row="wa" place={place} />);
    expect(at("dragOver", 70)).toBe(true);
    expect(shown()).toBe("b a c");
    // The gap is under the pointer now, so it stays.
    at("dragOver", 70);
    expect(shown()).toBe("b a c");
    at("dragOver", 115);
    expect(shown()).toBe("b c a");
    fireEvent.dragLeave(list());
    expect(shown()).toBe("a b c");
    expect(place).not.toHaveBeenCalled();
  });

  it("changes nothing for one put back beside a row that is left out", () => {
    const place = vi.fn(async () => true);
    const works = (id: string, later: number) => ({ ...entry(id, later), ring: "working" as const });
    const rows = oneRowEach([works("x", 3), entry("left", 2), works("y", 1)]);
    const { rerender } = render(<List rows={rows} place={place} />);
    pick("Recent activity");
    pick("Working");
    rerender(<List rows={rows} row="wx" place={place} />);
    at("dragOver", 70);
    expect(shown()).toBe("y x left");
    at("dragOver", 10);
    expect(shown()).toBe("x y left");
    at("drop", 10);
    expect(place).not.toHaveBeenCalled();
  });

  it("asks main for the new order on a drop, and shows it meanwhile", async () => {
    let done = (_: boolean) => undefined as void;
    const place = vi.fn(() => new Promise<boolean>((resolve) => (done = resolve)));
    const { rerender } = render(<List rows={before} row="wa" place={place} />);
    at("dragOver", 115);
    at("drop", 115);
    expect(place).toHaveBeenCalledExactlyOnceWith(["wb", "wc", "wa"]);
    rerender(<List rows={before} place={place} />);
    expect(shown()).toBe("b c a");
    const [a, b, c] = before as [WorkspaceEntry, WorkspaceEntry, WorkspaceEntry];
    rerender(<List rows={[b, c, a]} place={place} />);
    await act(async () => done(true));
    expect(shown()).toBe("b c a");
  });

  it("goes back when main couldn't, or when the drag ends without a drop", async () => {
    const place = vi.fn(async () => false);
    const { rerender } = render(<List rows={before} row="wa" place={place} />);
    at("dragOver", 115);
    await act(async () => void at("drop", 115));
    rerender(<List rows={before} place={place} />);
    expect(shown()).toBe("a b c");
    rerender(<List rows={before} row="wa" place={place} />);
    at("dragOver", 115);
    rerender(<List rows={before} place={place} />);
    expect(shown()).toBe("a b c");
    expect(place).toHaveBeenCalledTimes(1);
  });

  it("never draws the gap's order once the drag has ended", () => {
    const drawn: string[] = [];
    const { rerender } = render(<Watched row="wa" drawn={drawn} />);
    at("dragOver", 115);
    expect(drawn.at(-1)).toBe("b c a");
    drawn.length = 0;
    rerender(<Watched row={null} drawn={drawn} />);
    expect(new Set(drawn)).toEqual(new Set(["a b c"]));
  });

  it("asks nothing when the row is let go where it was", () => {
    const place = vi.fn(async () => true);
    render(<List rows={before} row="wa" place={place} />);
    at("dragOver", 10);
    at("drop", 10);
    expect(place).not.toHaveBeenCalled();
  });

  it("starts your order from the one you see when the rows were sorted by recent activity", async () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const place = vi.fn(async () => true);
    const { rerender } = render(<List rows={before} row="wa" place={place} />);
    expect(shown()).toBe("b c a");
    at("dragOver", 10);
    await act(async () => void at("drop", 10));
    expect(place).toHaveBeenCalledExactlyOnceWith(["wa", "wb", "wc"]);
    expect(localStorage.getItem("moonvane.workspaceSort")).toBe("own");
    rerender(<List rows={before} place={place} />);
    expect(shown()).toBe("a b c");
  });

  it("moves a row among those of its kind: the pinned, those that need you, the rest", async () => {
    const [a, b, c, d] = oneRowEach([entry("a", 1), waits(entry("b", 1)), entry("c", 1), entry("d", 1)]) as [
      WorkspaceEntry,
      WorkspaceEntry,
      WorkspaceEntry,
      WorkspaceEntry,
    ];
    const place = vi.fn(async () => true);
    render(<List rows={[a, b, c, { ...d, pinned: 1 }]} row="wc" place={place} />);
    expect(shown()).toBe("d b a c");
    at("dragOver", 0);
    expect(shown()).toBe("d b c a");
    await act(async () => void at("drop", 0));
    // Main keeps the others' places, so b is back between them once it no longer waits.
    expect(place).toHaveBeenCalledExactlyOnceWith(["wc", "wa"]);
  });

  it("leaves a row that needed you a moment ago its own place, though the list still holds it on top", async () => {
    const rest = ["a", "b", "c"].map((id) => entry(id, 1));
    const place = vi.fn(async () => true);
    const { rerender } = render(<List rows={oneRowEach([...rest, waits(entry("d", 1))])} place={place} />);
    fireEvent.pointerMove(list());
    rerender(<List rows={oneRowEach([...rest, entry("d", 1)])} row="wc" place={place} />);
    expect(shown()).toBe("d a b c");
    at("dragOver", 85);
    expect(shown()).toBe("d a c b");
    await act(async () => void at("drop", 85));
    expect(place).toHaveBeenCalledExactlyOnceWith(["wa", "wc", "wb", "wd"]);
  });

  it("lets anything else that is dragged pass", () => {
    render(<List rows={before} dragged />);
    expect(at("dragOver", 115)).toBe(false);
    expect(shown()).toBe("a b c");
  });
});

describe("moving a workspace one place", () => {
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const press = (name: string) => act(async () => void fireEvent.click(button(name)));

  it("asks main for the new order and shows it meanwhile, and a press before that is done does nothing", async () => {
    let done = (_: boolean): void => undefined;
    const place = vi.fn(() => new Promise<boolean>((resolve) => (done = resolve)));
    const { rerender } = render(<List rows={before} place={place} />);
    await press("down a");
    expect(shown()).toBe("b a c");
    await press("down a");
    expect(place).toHaveBeenCalledExactlyOnceWith(["wb", "wa", "wc"]);
    const [a, b, c] = before as [WorkspaceEntry, WorkspaceEntry, WorkspaceEntry];
    rerender(<List rows={[b, a, c]} place={place} />);
    await act(async () => done(true));
    await press("down a");
    expect(shown()).toBe("b c a");
    await act(async () => done(false));
    expect(shown()).toBe("b a c");
  });

  it("stops at the ends of the rows of its kind, and never moves a cloud session's", () => {
    const [a, b, c, d] = oneRowEach(["a", "b", "c", "d"].map((id) => entry(id, 1))) as [
      WorkspaceEntry,
      WorkspaceEntry,
      WorkspaceEntry,
      WorkspaceEntry,
    ];
    const cloud = { ...a, focus: { ...a.focus, cloud: true } } as WorkspaceEntry;
    render(<List rows={[cloud, { ...b, pinned: 1 }, c, d]} />);
    const can = (id: string) => (["up", "down"] as const).filter((way) => !button(`${way} ${id}`).disabled);
    expect(["a", "b", "c", "d"].map(can)).toEqual([[], [], ["down"], ["up"]]);
  });

  it("starts your order from the one you see when the rows were sorted by recent activity", async () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const place = vi.fn(async () => true);
    render(<List rows={before} place={place} />);
    expect(shown()).toBe("b c a");
    await press("up a");
    expect(place).toHaveBeenCalledExactlyOnceWith(["wb", "wa", "wc"]);
    expect(localStorage.getItem("moonvane.workspaceSort")).toBe("own");
  });
});

describe("the session a cloud session was brought home to", () => {
  const csv = csvHome.cloud?.[0];
  if (!csv?.home) throw new Error("The example has one brought home");
  const { cwd } = csv.home;
  const named = (id: string, name: string) => ({ ...entry(id, 1), name });
  const under = (rows: WorkspaceEntry[], cwds: Record<string, string>) =>
    underCloud(
      rows,
      [csv],
      Object.entries(cwds).map(([id, at]) => ({ id, cwd: at })),
    ).map((r) => r.under ?? null);

  it("stands under it as On this computer, or as what you named it", () => {
    const at = { "1": "/code/shop-api", "2": cwd };
    expect(under(oneRowEach([named("1", csv.name), named("2", csv.name)]), at)).toEqual([
      null,
      { row: csv.id, name: "On this computer" },
    ]);
    const plan = { ...named("3", csv.name), earlierPhases: [named("2", csv.name)] };
    expect(under(oneRowEach([plan]), { "2": cwd, "3": cwd })).toEqual([{ row: csv.id, name: "On this computer" }]);
    expect(under(oneRowEach([named("2", "Dates as ISO")]), at)).toEqual([{ row: csv.id, name: "Dates as ISO" }]);
  });

  it("stands there with what was started from it under it", () => {
    const id = counter();
    const group = join(sync([], ["2", "3"], id), "3", "2", id);
    const review = { ...named("3", "team-review"), startedBy: "2" };
    const rows = workspaceRows(group, [named("2", csv.name), review]);
    expect(under(rows, { "2": cwd, "3": cwd })).toEqual([{ row: csv.id, name: "On this computer" }]);
  });

  it("keeps its place where it shares a workspace, and only the first session in the worktree goes there", () => {
    const id = counter();
    const two = sync([], ["1", "2"], id);
    const group = move(two, "1", { pane: two[1]?.root.id ?? "", zone: "centre" }, id);
    const rows = workspaceRows(group, [named("1", "Login"), named("2", csv.name)]);
    expect(under(rows, { "1": "/code/shop-api", "2": cwd })).toEqual([null]);
    expect(under(oneRowEach([named("2", csv.name), named("3", "Another")]), { "2": cwd, "3": cwd })).toEqual([
      { row: csv.id, name: "On this computer" },
      null,
    ]);
  });
});

describe("a review skill's session, grouped by project", () => {
  const pull = {
    ...{ organization: "contoso", project: "shop", repositoryId: "r", repository: "shop-api", id: 7 },
    ...{ title: "Check the dates", source: "feature/dates" },
  };
  const repository = { id: "dev.azure.com/contoso/shop/shop-api", name: "shop-api" };
  const info = (id: string, cwd: string, more: Partial<SessionInfo>): SessionInfo => ({
    ...{ id, cwd, title: id, state: "running", startedAt: NOW, turns: 0, ...more },
  });
  const review = info("review", "/reviews/7", { pull });
  // Your folder has another branch out, with files that aren't committed.
  const yours = { repository, workBranch: "feature/export", workLeft: { files: 3, commits: 0 } };
  const works = info("works", "/code/shop-api", yours);
  const skill = info("skill", "/code/shop-api", { ...yours, skill: { name: "team-review", pull } });
  const rowsOf = (...all: SessionInfo[]) =>
    oneRowEach(
      all.map((s) => ({
        ...{ ...entry(s.id, 0), at: atOf(s, { state: "signed-out" }, all) },
        ...(s.workLeft && { workLeft: s.workLeft }),
      })),
    );
  const blocksOf = (...all: SessionInfo[]) =>
    byProject(
      rowsOf(...all).map((r) => ({ id: r.id, rows: [r] })),
      () => false,
    );

  it("stands with its pull request's review, whose branch doesn't count your folder's files", () => {
    const [project, ...others] = blocksOf(works, skill, review);
    expect(others).toEqual([]);
    expect(told([project as Block])).toBe("shop-api( works feature/dates( skill review ) )");
    expect(project?.parts?.[1]?.heading?.workLeft).toBeUndefined();
  });

  it("names its pull request's branch without your folder's files while no session has that open", () => {
    const blocks = blocksOf(works, skill);
    expect(told(blocks)).toBe("shop-api( works skill )");
    const row = said(blocks[0]?.parts?.[1]?.rows[0] as WorkspaceEntry, blocks);
    expect(row.focus).toMatchObject({ where: "feature/dates" });
    expect(row.focus.workLeft).toBeUndefined();
  });

  it("counts the files of the branch when your folder has your own pull request out", () => {
    const on = { ...yours, workBranch: pull.source };
    const blocks = blocksOf(info("own", "/code/shop-api", { ...on, own: pull }), { ...skill, ...on });
    expect(told(blocks)).toBe("shop-api( feature/dates( own skill ) )");
    expect(blocks[0]?.parts?.[0]?.heading?.workLeft).toEqual({ files: 3, commits: 0 });
  });
});

describe("the workspaces grouped by project", () => {
  const api = { id: "github.com/harbor/api", name: "api" };
  const web = { id: "github.com/harbor/web", name: "web" };
  const notes = { id: "/home/me/notes", name: "notes" };
  const inside = (
    id: string,
    activeAt: number,
    repository: Place,
    branch?: string,
    folder = `/code/${repository.name}`,
  ) => ({
    ...entry(id, activeAt),
    at: { repository, folder, ...(branch !== undefined && { branch }) },
  });
  const blocks = () => screen.getByRole("status").textContent;
  const group = () => pick("Project");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const a = inside("a", 1, api, "dates");
  const b = inside("b", 2, web);
  const c = inside("c", 3, api);
  const d = inside("d", 4, api, "dates");
  const e = inside("e", 5, notes);

  it("puts each under its repository, and those that share a branch under that, until you turn it off", () => {
    render(<List rows={oneRowEach([a, b, c, d, e])} />);
    expect(blocks()).toBe("a b c d e");
    group();
    expect(blocks()).toBe("api( dates( a d ) c ) web( b ) notes( e )");
    expect(shown()).toBe("a d c b e");
    cleanup();
    render(<List rows={oneRowEach([a, b, c, d, e])} />);
    expect(blocks()).toBe("api( dates( a d ) c ) web( b ) notes( e )");
    pick("Nothing");
    expect(blocks()).toBe("a b c d e");
  });

  it("names no branch for one session alone on it, nor for two clones that are each on their own", () => {
    render(<List rows={oneRowEach([a, inside("f", 1, api, "dates", "/code/api-2")])} />);
    group();
    expect(blocks()).toBe("api( a f )");
  });

  it("keeps the pinned, what needs you and a session whose repository isn't known over all projects", () => {
    const waits = { ...d, ring: "waiting" as const };
    const [first, ...rest] = oneRowEach([c, a, b, waits, entry("new", 9)]);
    render(<List rows={[{ ...(first as WorkspaceEntry), pinned: 0 }, ...rest]} />);
    group();
    expect(blocks()).toBe("c d new api( a ) web( b )");
  });

  it("keeps a review in its project when its chat ends on a question, but not when a push waits for you", () => {
    const review = { ...d, pull: true, asks: true };
    const { rerender } = render(<List rows={oneRowEach([b, review, c])} />);
    group();
    expect(blocks()).toBe("web( b ) api( d c )");
    rerender(<List rows={oneRowEach([b, { ...review, ring: "waiting" }, c])} />);
    expect(blocks()).toBe("d web( b ) api( c )");
  });

  it("puts the project first that had the most recent activity", () => {
    render(<List rows={oneRowEach([a, b, c, inside("f", 9, web)])} />);
    group();
    pick("Recent activity");
    expect(blocks()).toBe("web( f b ) api( c a )");
  });

  it("tells two repositories of the same name apart by their owner", () => {
    render(<List rows={oneRowEach([a, inside("f", 1, { id: "github.com/me/api", name: "api" })])} />);
    group();
    expect(blocks()).toBe("harbor/api( a ) me/api( f )");
  });

  it("goes by a workspace's first session, whichever of its tabs you open", () => {
    const [ra, rb] = oneRowEach([a, b]);
    const tabs = { ...(ra as WorkspaceEntry), sessions: [a, b] };
    const { rerender } = render(<List rows={[tabs]} />);
    group();
    expect(blocks()).toBe("api( a )");
    rerender(<List rows={[{ ...tabs, focus: (rb as WorkspaceEntry).focus }]} />);
    expect(blocks()).toBe("api( b )");
  });

  it("holds still one that starts or stops to need you while the pointer moves over the list", () => {
    const { rerender } = render(<List rows={oneRowEach([a, b, c])} />);
    group();
    fireEvent.pointerMove(list());
    rerender(<List rows={oneRowEach([a, b, { ...c, ring: "waiting" }])} />);
    expect(blocks()).toBe("api( a c ) web( b )");
    fireEvent.pointerLeave(list());
    expect(blocks()).toBe("c api( a ) web( b )");
    fireEvent.pointerMove(list());
    rerender(<List rows={oneRowEach([a, b, c])} />);
    expect(blocks()).toBe("c api( a ) web( b )");
  });

  it("moves a session within its project, a branch as one, and a project with all in it", async () => {
    const place = vi.fn(async () => true);
    render(<List rows={oneRowEach([a, b, c, d, e])} place={place} />);
    group();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "down c" }).disabled).toBe(true);
    await act(async () => press("down dates"));
    expect(place).toHaveBeenLastCalledWith(["wc", "wa", "wd"]);
    await act(async () => press("down a"));
    expect(place).toHaveBeenLastCalledWith(["wd", "wa"]);
    await act(async () => press("up notes"));
    expect(place).toHaveBeenLastCalledWith(["wa", "wd", "wc", "we", "wb"]);
  });

  it("shows a project where it lands until main has put it there", async () => {
    let done = (_: boolean) => {};
    render(<List rows={oneRowEach([a, b, e])} place={() => new Promise((r) => (done = r))} />);
    group();
    press("up notes");
    expect(blocks()).toBe("api( a ) notes( e ) web( b )");
    await act(async () => done(false));
    expect(blocks()).toBe("api( a ) web( b ) notes( e )");
  });
});
