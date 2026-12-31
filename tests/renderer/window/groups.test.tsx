// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { narrowTo } from "../../../src/renderer/places/narrowed.js";
import { useGroups } from "../../../src/renderer/window/groups.js";
import { sessionMenu } from "../../../src/renderer/window/row-menu.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import { oneRowEach } from "../../../src/renderer/window/sessions.js";
import type { SessionEntry, WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import { WorkspaceList } from "../../../src/renderer/window/WorkspaceList.js";
import type { MoonVaneBridge } from "../../../src/shared/ipc.js";
import type { Place } from "../../../src/shared/place.js";
import type { Group } from "../../../src/shared/workspaces.js";
import { rowActions } from "../../helpers/row-actions.js";
import "../../helpers/setup-ui-sdk.js";

const DAY = 24 * 60 * 60_000;
const NOW = Date.now();

/** A workspace with one session, in a repository and maybe in a group. */
function row(id: string, repository: string, over: Partial<SessionEntry & { group: string; pinned: number }> = {}) {
  const { group, pinned, ...session } = over;
  const [its] = oneRowEach([
    {
      ...{ id, name: id, ring: "idle", status: "Idle", age: "now", path: `~/${repository}`, activeAt: NOW },
      at: { repository: { id: repository, name: repository }, folder: `/${repository}` },
      ...session,
    },
  ]);
  return { ...its, ...(group && { group }), ...(pinned && { pinned }) } as WorkspaceEntry;
}

const RELEASE: Group = { id: "g1", name: "Release 4.2" };
const LATER: Group = { id: "g2", name: "Later" };
const rows = [
  row("a1", "api"),
  row("a2", "api", { group: "g1" }),
  row("s1", "shop", { group: "g1" }),
  row("s2", "shop"),
  row("s3", "shop"),
];

interface SidebarProps {
  rows: WorkspaceEntry[];
  groups: Group[];
  drags?: string | null;
  asked: ReturnType<typeof asks>;
  main?: ReturnType<typeof mainWith>;
}

const inGroup = (group: string | null) => (row: WorkspaceEntry) => {
  const { group: _, ...rest } = row;
  return group === null ? rest : { ...rest, group };
};

/** Main's groups and rows, which do what the window asks; `row` has it change a workspace by itself. */
function mainWith(groups: Group[], asked: ReturnType<typeof asks>) {
  let own = groups;
  let push: (groups: Group[]) => void = () => undefined;
  const now = (next: Group[]) => {
    own = next;
    act(() => push(own));
  };
  const main = {
    row: (_session: string, _to: (row: WorkspaceEntry) => WorkspaceEntry): void => undefined,
  };
  const bridge = {
    on: (fn: typeof push) => {
      push = fn;
      fn(own);
      return () => undefined;
    },
    make: async (name: string, session: string) => {
      now([...own, { id: "made", name }]);
      act(() => main.row(session, inGroup("made")));
      return "made";
    },
    rename: async (id: string, name: string) => {
      asked.rename(id, name);
      now(own.map((g) => (g.id === id ? { id, name } : g)));
    },
    remove: async (id: string) => asked.remove(id),
    order: async (ids: string[]) => {
      asked.groups(ids.join(" "));
      now(ids.flatMap((id) => own.find((g) => g.id === id) ?? []));
    },
    put: async (session: string, id: string | null) => {
      asked.put(session, id);
      act(() => main.row(session, inGroup(id)));
    },
  };
  window.moonvane = { groups: bridge } as unknown as MoonVaneBridge;
  return main;
}

/** The sidebar's list over a main that does what it is asked: what it was asked is in `asked`. */
function Sidebar({ rows: first, groups: own, drags = null, asked, ...given }: SidebarProps) {
  const [rows, setRows] = useState(first);
  const [main] = useState(() => given.main ?? mainWith(own, asked));
  const groups = useGroups(asked.error);
  main.row = (session, to) => setRows((all) => all.map((r) => (r.focus.id === session ? to(r) : r)));
  const drag = { on: drags !== null, row: drags };
  const place = async (ids: string[]) => {
    asked.place(ids.map((id) => rows.find((r) => r.id === id)?.focus.id).join(" "));
    return true;
  };
  const order = useRowOrder(rows, drag, place, null, groups);
  return (
    <div data-testid="list" {...order.hold}>
      <WorkspaceList
        {...{ order, groups, shown: null, rail: false, vimKeys: false, mac: true }}
        drag={{ ...drag, session: null, over: null, source: () => ({}) as never, target: () => ({}) as never }}
        draw={(r) => (
          <p key={r.id} data-row={r.id} onDoubleClick={() => groups.make(r.focus.id)}>
            {r.focus.id}
          </p>
        )}
      />
    </div>
  );
}

const asks = () => ({
  put: vi.fn(),
  groups: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  place: vi.fn(),
  error: vi.fn(),
});
const list = () => screen.getByTestId("list");
const LINES = ".kd-headed-line, .kd-headed-none, p[data-row]";
/** What stands in the list, line by line; a heading by its name. */
const lines = () =>
  [...list().querySelectorAll(LINES)].map((el) => el.querySelector(".kd-headed-name")?.textContent ?? el.textContent);
const group = (name: string) => screen.getByRole("region", { name });
const under = (name: string) => [...group(name).querySelectorAll("p[data-row]")].map((el) => el.textContent).join(" ");

/** The pointer over the middle of the `n`th line, each 40 high, as they stand now. */
function at(type: "dragOver" | "drop", n: number) {
  const all = [...list().querySelectorAll(LINES)];
  const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const its = all.flatMap((el, i) => (this === el || this.contains(el) ? [i] : []));
    return new DOMRect(0, (its[0] ?? 0) * 40, 200, its.length * 40);
  });
  const e = createEvent[type](list(), { dataTransfer: { dropEffect: "" } });
  Object.defineProperty(e, "clientY", { value: n * 40 + 20 });
  fireEvent(list(), e);
  boxes.mockRestore();
}

const grouped = () => localStorage.setItem("moonvane.workspaceGrouping", "project");
const openMenu = (name: string) =>
  fireEvent.contextMenu(within(group(name)).getByRole("button", { name: new RegExp(name) }));
const choose = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${name}`) }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  act(() => narrowTo(null));
});

describe("your groups in the sidebar", () => {
  it("stand over the projects, and over the workspaces in none while nothing is grouped", () => {
    grouped();
    const { unmount } = render(<Sidebar rows={rows} groups={[RELEASE, LATER]} asked={asks()} />);
    const release = ["Release 4.2", "a2", "s1", "Later", "Drag a workspace here"];
    expect(lines()).toEqual([...release, "api", "a1", "shop", "s2", "s3"]);
    unmount();
    localStorage.clear();
    render(<Sidebar rows={rows} groups={[RELEASE, LATER]} asked={asks()} />);
    expect(lines()).toEqual([...release, "a1", "s2", "s3"]);
  });

  it("leave a pinned workspace and one that needs you over all, and say nothing of a drag while they hold one", () => {
    const waits = row("s1", "shop", { group: "g1", ring: "waiting" });
    render(<Sidebar rows={[row("a1", "api", { group: "g1", pinned: 1 }), waits]} groups={[RELEASE]} asked={asks()} />);
    expect(lines()).toEqual(["a1", "s1", "Release 4.2"]);
  });

  it("keep a workspace that was idle for days, which else goes under the line of those", () => {
    const old = { activeAt: NOW - 3 * DAY };
    render(
      <Sidebar
        rows={[row("a1", "api", old), row("s1", "shop", { ...old, group: "g1" })]}
        groups={[RELEASE]}
        asked={asks()}
      />,
    );
    expect(lines()).toEqual(["Release 4.2", "s1", "1 idle for over a day"]);
  });

  it("fold when the title bar's place has none of their workspaces, until you open them", () => {
    render(
      <Sidebar
        rows={[row("a1", "api", { group: "g1" }), row("s1", "shop", { group: "g2" })]}
        groups={[RELEASE, LATER]}
        asked={asks()}
      />,
    );
    act(() => narrowTo({ id: "api", name: "api", repositories: ["api"] } as unknown as Place));
    expect(lines()).toEqual(["Release 4.2", "a1", "Later"]);
    fireEvent.click(within(group("Later")).getByRole("button"));
    expect(under("Later")).toBe("s1");
  });

  it("take a workspace that is dropped on them, at the place it was dropped", async () => {
    grouped();
    const asked = asks();
    render(<Sidebar rows={rows} groups={[RELEASE, LATER]} drags="ws2" asked={asked} />);
    at("dragOver", 1);
    expect(under("Release 4.2")).toBe("s2 a2 s1");
    await act(async () => at("drop", 1));
    expect(asked.put).toHaveBeenCalledExactlyOnceWith("s2", "g1");
    expect(asked.place).toHaveBeenCalledExactlyOnceWith("s2 a2 s1");
    expect(under("Release 4.2")).toBe("s2 a2 s1");
    expect(under("shop")).toBe("s3");
  });

  it("take one into an empty group, and give one back to its project when it is dragged off them", async () => {
    grouped();
    const asked = asks();
    const { unmount } = render(<Sidebar rows={rows} groups={[RELEASE, LATER]} drags="wa1" asked={asked} />);
    at("dragOver", 4);
    expect(lines()).toEqual(["Release 4.2", "a2", "s1", "Later", "a1", "shop", "s2", "s3"]);
    await act(async () => at("drop", 4));
    expect(asked.put).toHaveBeenLastCalledWith("a1", "g2");
    unmount();
    render(<Sidebar rows={rows} groups={[RELEASE]} drags="ws1" asked={asked} />);
    at("dragOver", 7);
    await act(async () => at("drop", 7));
    expect(asked.put).toHaveBeenLastCalledWith("s1", null);
    expect(under("Release 4.2")).toBe("a2");
    expect(under("shop")).toContain("s1");
  });

  it("take one by recent activity without making that your own order", async () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const asked = asks();
    render(<Sidebar rows={rows} groups={[RELEASE]} drags="ws2" asked={asked} />);
    at("dragOver", 1);
    await act(async () => at("drop", 1));
    expect(asked.put).toHaveBeenCalledExactlyOnceWith("s2", "g1");
    expect(asked.place).not.toHaveBeenCalled();
    expect(localStorage.getItem("moonvane.workspaceSort")).toBe("recent");
  });

  it("change places by a drag of one's heading, by the keys and from its menu, an empty one too", async () => {
    localStorage.setItem("moonvane.workspaceSort", "recent");
    const asked = asks();
    const { unmount } = render(<Sidebar rows={rows} groups={[RELEASE, LATER]} drags="g2" asked={asked} />);
    at("dragOver", 0);
    expect(lines().slice(0, 3)).toEqual(["Later", "Drag a workspace here", "Release 4.2"]);
    await act(async () => at("drop", 0));
    expect(asked.groups).toHaveBeenLastCalledWith("g2 g1");
    expect(localStorage.getItem("moonvane.workspaceSort")).toBe("recent");
    unmount();
    render(<Sidebar rows={rows} groups={[RELEASE, LATER]} asked={asked} />);
    const later = within(group("Later")).getByRole("button");
    await act(async () => void fireEvent.keyDown(later, { key: "ArrowUp", altKey: true }));
    expect(asked.groups).toHaveBeenCalledTimes(2);
    expect(lines()[0]).toBe("Later");
    openMenu("Later");
    await act(async () => void choose("Move down"));
    expect(lines()[0]).toBe("Release 4.2");
  });

  it("are named in the list: ↵ and leaving the field save, Esc and an empty name don't", () => {
    const asked = asks();
    render(<Sidebar rows={rows} groups={[RELEASE]} asked={asked} />);
    const name = (typed: string) => {
      openMenu("Release 4.2");
      choose("Rename");
      const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Name of the group" });
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, { target: { value: typed } });
      return field;
    };
    fireEvent.keyDown(name("Someday"), { key: "Escape" });
    expect(document.activeElement).toBe(within(group("Release 4.2")).getByRole("button"));
    fireEvent.blur(name("  "));
    expect(asked.rename).not.toHaveBeenCalled();
    fireEvent.keyDown(name(" Release 4.3 "), { key: "Enter" });
    expect(asked.rename).toHaveBeenCalledExactlyOnceWith("g1", "Release 4.3");
    expect(document.activeElement).toBe(within(group("Release 4.3")).getByRole("button"));
  });

  it("show a new one with its name to write, also where the list shows only what needs you", async () => {
    localStorage.setItem("moonvane.workspacesShow", "waiting");
    const asked = asks();
    const main = mainWith([], asked);
    render(<Sidebar rows={[row("a1", "api", { ring: "waiting" })]} groups={[]} main={main} asked={asked} />);
    await act(async () => void fireEvent.doubleClick(screen.getByText("a1")));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name of the group" }));
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    expect(lines()).toEqual(["a1"]);
  });

  it("keep a workspace that needed you a moment ago when it is dragged among those over them", async () => {
    const asked = asks();
    const main = mainWith([RELEASE], asked);
    const waits = [row("a1", "api", { ring: "waiting" }), row("s1", "shop", { group: "g1", ring: "waiting" })];
    render(<Sidebar rows={waits} groups={[RELEASE]} drags="ws1" main={main} asked={asked} />);
    act(() => main.row("s1", () => row("s1", "shop", { group: "g1" })));
    expect(lines()).toEqual(["a1", "s1", "Release 4.2"]);
    at("dragOver", 0);
    await act(async () => at("drop", 0));
    expect(asked.put).not.toHaveBeenCalled();
  });

  it("get a plan's next phase once the pointer leaves the list, and a workspace you put in one at once", async () => {
    const asked = asks();
    const main = mainWith([RELEASE], asked);
    const waits = [row("a1", "api"), row("s1", "shop", { ring: "waiting" })];
    render(<Sidebar rows={waits} groups={[RELEASE]} main={main} asked={asked} />);
    fireEvent.pointerMove(list());
    act(() => main.row("s1", () => row("s1", "shop", { group: "g1" })));
    expect(lines()[0]).toBe("s1");
    fireEvent.pointerLeave(list());
    expect(lines()).toEqual(["Release 4.2", "s1", "a1"]);
    fireEvent.pointerMove(list());
    await act(async () => void fireEvent.doubleClick(screen.getByText("a1")));
    expect(under("New group")).toBe("a1");
  });

  it("are taken away from their menu", () => {
    const asked = asks();
    render(<Sidebar rows={rows} groups={[RELEASE]} asked={asked} />);
    openMenu("Release 4.2");
    choose("Remove group");
    expect(asked.remove).toHaveBeenCalledExactlyOnceWith("g1");
  });

  it("are listed in a workspace's menu, with the one it is in ticked, a new one and the way out", () => {
    const actions = rowActions();
    const [session] = (rows[1] as WorkspaceEntry).sessions as [SessionEntry];
    const moveTo = (its: string | undefined) => {
      const context = { chips: () => "", mac: true, vimKeys: false, actions, onPlace: vi.fn(), pinned: false };
      const menu = sessionMenu(session, { ...context, groups: { list: [RELEASE, LATER], its } }).flat();
      const entry = menu.find((e) => e.label === "Move to group");
      return entry && "groups" in entry ? entry.groups : [];
    };
    const [yours = [], others = []] = moveTo("g1");
    expect(yours.map((e) => [e.label, e.checked])).toEqual([
      ["Release 4.2", true],
      ["Later", false],
    ]);
    yours[1]?.onSelect();
    expect(actions.putIn).toHaveBeenLastCalledWith("a2", "g2");
    expect(others.map((e) => e.label)).toEqual(["New group…", "Take out of its group"]);
    others[0]?.onSelect();
    expect(actions.newGroup).toHaveBeenCalledExactlyOnceWith("a2");
    others[1]?.onSelect();
    expect(actions.putIn).toHaveBeenLastCalledWith("a2", null);
    expect(moveTo(undefined)[1]?.map((e) => e.label)).toEqual(["New group…"]);
  });
});
