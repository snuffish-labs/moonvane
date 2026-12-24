// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STILL_MS, useRowOrder } from "../../../src/renderer/window/row-order.js";
import { SortMenu } from "../../../src/renderer/window/SortMenu.js";
import { oneRowEach, workspaceRows } from "../../../src/renderer/window/sessions.js";
import type { SessionEntry, WorkspaceEntry } from "../../../src/renderer/window/Window.js";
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

function List({ rows, dragged = false }: { rows: readonly WorkspaceEntry[]; dragged?: boolean }) {
  const order = useRowOrder(rows, dragged);
  return (
    <>
      <SortMenu sort={order.sort} onSort={order.onSort} />
      <button type="button" onClick={() => order.onHints(true)}>
        hints
      </button>
      <button type="button" onClick={() => order.onPin(true)}>
        pin
      </button>
      <div data-testid="list" {...order.hold}>
        {order.rows.map((r) => (
          <button type="button" key={r.id}>
            {r.focus.id}
          </button>
        ))}
      </div>
    </>
  );
}

const list = () => screen.getByTestId("list");
const shown = () => [...list().children].map((c) => c.textContent).join(" ");

function pick(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Sort workspaces" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name }));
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
    const group = move(two, "c", { row: two[0]?.id ?? "" }, id);
    render(<List rows={workspaceRows(group, [entry("a", 1), entry("b", 2), entry("c", 3)])} />);
    expect(shown()).toBe("c b");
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
