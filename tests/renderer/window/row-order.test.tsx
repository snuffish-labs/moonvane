// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { csvHome } from "../../../src/renderer/example/cloud-csv-data.js";
import type { Block } from "../../../src/renderer/window/blocks.js";
import { STILL_MS, useRowOrder } from "../../../src/renderer/window/row-order.js";
import { oneRowEach, underCloud, workspaceRows } from "../../../src/renderer/window/sessions.js";
import { ViewMenu } from "../../../src/renderer/window/ViewMenu.js";
import type { SessionEntry, WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import type { Place } from "../../../src/shared/place.js";
import { counter, move, sync } from "../../../src/shared/workspaces.js";
import "../../helpers/setup-ui-sdk.js";

const entry = (id: string, activeAt: number): SessionEntry => ({
  id,
  name: id,
  ring: "idle",
  status: "Idle",
  age: "now",
  path: "~/p",
  activeAt,
});

/** The list as words: "a api( b feature( c d ) )". */
const told = (blocks: readonly Block[]): string =>
  blocks
    .map((b) => (b.parts ? `${b.heading?.name}( ${told(b.parts)} )` : b.rows.map((r) => r.focus.id).join(" ")))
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
}
function List({ rows, dragged = false, row = null, place = async () => true }: ListProps) {
  const order = useRowOrder(rows, { on: dragged || row !== null, row }, place);
  return (
    <>
      <ViewMenu {...order} />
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

const list = () => screen.getByTestId("list");
const shown = () => [...list().children].map((c) => c.textContent).join(" ");

function pick(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "List view" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name }));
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
  const order = useRowOrder(before, { on: row !== null, row }, async () => true);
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
