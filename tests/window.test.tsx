// @vitest-environment jsdom
import { EMPTY_USAGE } from "@kladler/core/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type { SessionState } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ageOf, folderName, nameOf, rowStatus, shortPath, statusOf } from "../src/renderer/window/sessions.js";
import { HISTORY, HOME, NEEDS_YOU, PULLS, type SessionEntry, Window } from "../src/renderer/window/Window.js";

afterEach(cleanup);

const idle: SessionState = {
  connected: true,
  unreachable: false,
  busy: false,
  stopped: false,
  cards: [],
  inbox: [],
  context: { cwd: "/Users/snuffish/Projects/kladler" },
  usage: EMPTY_USAGE,
  settings: null,
};

const entry = (id: string, name: string): SessionEntry => ({
  id,
  name,
  ring: "idle",
  status: "Idle",
  age: "now",
  path: `~/Projects/${name}`,
});

function win(
  mac: boolean,
  sessions: SessionEntry[],
  onNext = vi.fn(),
  onReview = vi.fn(),
  onNew = vi.fn(),
  onShortcuts = vi.fn(),
  onPalette = vi.fn(),
  onRename = vi.fn(),
  onArchive = vi.fn(),
  over: Partial<Parameters<typeof Window>[0]> = {},
) {
  const onSelect = vi.fn();
  render(
    <Window
      mac={mac}
      sessions={sessions}
      waiting={2}
      pulls={3}
      review={false}
      onReview={onReview}
      onNext={onNext}
      onNew={onNew}
      onShortcuts={onShortcuts}
      onPalette={onPalette}
      onRename={onRename}
      onArchive={onArchive}
      selected="a"
      meters={null}
      setup={null}
      banner={null}
      onSelect={onSelect}
      onTheme={vi.fn()}
      onSettings={vi.fn()}
      onDropFolder={vi.fn()}
      notice={null}
      {...over}
    >
      <p>stage</p>
    </Window>,
  );
  return onSelect;
}

describe("the window", () => {
  it("lists the sessions with ⌘1–9 and shows the selected one's view", () => {
    win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    const rows = within(screen.getByRole("navigation", { name: "Sessions" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Needs you2⌘0",
      "New session⌘N",
      "Pull requests3⇧⌘P",
      "kladler⌘1Idle · now~/Projects/kladler",
      "dotfiles⌘2Idle · now~/Projects/dotfiles",
      "History⌘Y",
    ]);
    expect(rows[3]?.getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("stage")).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALIdle · now");
  });

  it("selects a session with ⌘ and its number on a Mac", () => {
    const onSelect = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    expect(onSelect).toHaveBeenCalledWith("b");
    fireEvent.keyDown(window, { key: "2", ctrlKey: true });
    fireEvent.keyDown(window, { key: "3", metaKey: true });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("selects with Ctrl off a Mac", () => {
    const onSelect = win(false, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.keyDown(window, { key: "2", metaKey: true });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(onSelect.mock.calls).toEqual([["a"]]);
    expect(within(screen.getByRole("navigation", { name: "Sessions" })).getAllByRole("button")[4]?.textContent).toBe(
      "dotfilesCtrl2Idle · now~/Projects/dotfiles",
    );
  });

  it("opens Needs you with ⌘0 and its entry, and asks for the next card with ⌘J", () => {
    const onNext = vi.fn();
    const onSelect = win(true, [entry("a", "kladler")], onNext);
    fireEvent.keyDown(window, { key: "0", metaKey: true });
    fireEvent.click(screen.getByText("Needs you"));
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(onSelect.mock.calls).toEqual([[NEEDS_YOU], [NEEDS_YOU]]);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("opens the palette with ⌘K, or Ctrl+K off a Mac", () => {
    const onPalette = vi.fn();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), onPalette);
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(onPalette).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(onPalette).toHaveBeenCalledOnce();
  });

  it("opens History with ⌘Y or its entry", () => {
    const onSelect = win(true, [entry("a", "kladler")]);
    fireEvent.keyDown(window, { key: "y", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^History/ }));
    expect(onSelect.mock.calls).toEqual([[HISTORY], [HISTORY]]);
  });

  it("opens Pull requests with ⇧⌘P or its entry", () => {
    const onSelect = win(true, [entry("a", "kladler")]);
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Pull requests/ }));
    expect(onSelect.mock.calls).toEqual([[PULLS], [PULLS]]);
  });

  it("opens the New session sheet with ⌘N or its entry", () => {
    const onNew = vi.fn();
    win(false, [entry("a", "kladler")], vi.fn(), vi.fn(), onNew);
    fireEvent.keyDown(window, { key: "n", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: /New session/ }));
    expect(onNew).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /New session/ }).textContent).toBe("New sessionCtrlN");
  });

  it("opens home with ⇧⌘N, and ⌘N still opens the New session sheet", () => {
    const onNew = vi.fn();
    const onSelect = win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), onNew);
    fireEvent.keyDown(window, { key: "N", metaKey: true, shiftKey: true });
    expect(onSelect.mock.calls).toEqual([[HOME]]);
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "n", metaKey: true });
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it("opens the selected session's review with ⇧⌘R or the breadcrumb's Review, and its name goes back", () => {
    const onReview = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), onReview);
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe(
      "~/Projects/kladler/kladlerReview⇧⌘R",
    );
    fireEvent.click(screen.getByRole("button", { name: /^Review/ }));
    cleanup();
    win(true, [entry("a", "kladler")], vi.fn(), onReview, vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      review: true,
    });
    const crumb = screen.getByRole("navigation", { name: "Where you are" });
    expect(crumb.textContent).toBe("~/Projects/kladler/kladler/Review");
    fireEvent.click(within(crumb).getByRole("button", { name: "kladler" }));
    expect(onReview.mock.calls).toEqual([[true], [true], [false]]);
  });

  it("names the window's own views across all projects in the breadcrumb, and home has none", () => {
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), {
      selected: NEEDS_YOU,
      review: null,
    });
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe("all projects/Needs you");
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMAL1 session");
    cleanup();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { selected: null, review: null });
    expect(screen.queryByRole("navigation", { name: "Where you are" })).toBeNull();
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALNo sessions running");
  });

  it("searches with the title bar's field, jumps to Needs you from its pill, and switches light or dark", () => {
    const onPalette = vi.fn();
    const onTheme = vi.fn();
    const onSelect = win(
      true,
      [entry("a", "kladler")],
      vi.fn(),
      vi.fn(),
      vi.fn(),
      vi.fn(),
      onPalette,
      vi.fn(),
      vi.fn(),
      {
        onTheme,
      },
    );
    const search = screen.getByRole("button", { name: /^Search sessions, screens, commands/ });
    expect(search.textContent).toBe("Search sessions, screens, commands⌘K");
    fireEvent.click(search);
    fireEvent.click(screen.getByRole("button", { name: "waiting 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch light or dark" }));
    expect([onPalette.mock.calls.length, onSelect.mock.calls, onTheme.mock.calls.length]).toEqual([
      1,
      [[NEEDS_YOU]],
      1,
    ]);
  });

  it("says in the status bar what the shown session waits on, unless a notice takes its place", () => {
    const waiting: SessionEntry = { ...entry("a", "kladler"), ring: "waiting", status: "Question", age: "11m" };
    win(true, [waiting]);
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALWaiting on you · Question · 11m");
    cleanup();
    win(true, [waiting], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { notice: "Connecting…" });
    expect(screen.getByRole("contentinfo").textContent).toBe("NORMALConnecting…");
  });

  it("renames the selected session with ⌘R and archives it with ⌘⌫, but ⌘⌫ in a text field stays the field's", () => {
    const onRename = vi.fn();
    const onArchive = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), onRename, onArchive);
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    fireEvent.keyDown(window, { key: "Backspace", metaKey: true });
    const box = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(box, { key: "Backspace", metaKey: true });
    box.remove();
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.setAttribute("role", "dialog");
    fireEvent.keyDown(sheet.appendChild(document.createElement("button")), { key: "Backspace", metaKey: true });
    sheet.remove();
    expect([onRename.mock.calls.length, onArchive.mock.calls.length]).toEqual([1, 1]);
  });

  it("opens the shortcuts sheet with ?, but not while typing or with ⌘", () => {
    const onShortcuts = vi.fn();
    win(true, [entry("a", "kladler")], vi.fn(), vi.fn(), vi.fn(), onShortcuts);
    const box = document.body.appendChild(document.createElement("textarea"));
    fireEvent.keyDown(box, { key: "?", shiftKey: true });
    fireEvent.keyDown(window, { key: "?", shiftKey: true, metaKey: true });
    expect(onShortcuts).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(onShortcuts).toHaveBeenCalledOnce();
    box.remove();
  });

  it("selects a session by clicking its row", () => {
    const onSelect = win(true, [entry("a", "kladler"), entry("b", "dotfiles")]);
    fireEvent.click(screen.getByText("dotfiles"));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("says there are no sessions yet, and starts one in a folder dropped there", () => {
    const onDropFolder = vi.fn();
    win(true, [], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), { onDropFolder, selected: null });
    const empty = screen.getByRole("region", { name: "No sessions yet" });
    const folder = new File([], "kladler");
    fireEvent.dragOver(empty, { dataTransfer: { files: [folder] } });
    expect(empty.hasAttribute("data-over")).toBe(true);
    fireEvent.drop(empty, { dataTransfer: { files: [folder] } });
    expect(empty.hasAttribute("data-over")).toBe(false);
    expect(onDropFolder).toHaveBeenCalledWith(folder);
    cleanup();
    win(true, [entry("a", "kladler")]);
    expect(screen.queryByRole("region", { name: "No sessions yet" })).toBeNull();
  });

  it("leaves room for the traffic lights only on a Mac", () => {
    win(true, []);
    expect(document.querySelector(".kd-titlebar")?.hasAttribute("data-inset")).toBe(true);
    cleanup();
    win(false, []);
    expect(document.querySelector(".kd-titlebar")?.hasAttribute("data-inset")).toBe(false);
  });
});

describe("the window's normal mode", () => {
  /** The window showing `selected`, with `view` as its main region's content. */
  function shown(selected: string, view: ReactNode) {
    return (
      <Window
        mac={true}
        sessions={[entry("a", "kladler"), entry("b", "dotfiles")]}
        waiting={0}
        pulls={0}
        review={null}
        onReview={vi.fn()}
        onNext={vi.fn()}
        onNew={vi.fn()}
        onShortcuts={vi.fn()}
        onPalette={vi.fn()}
        onRename={vi.fn()}
        onArchive={vi.fn()}
        selected={selected}
        meters={null}
        setup={null}
        banner={null}
        onSelect={vi.fn()}
        onTheme={vi.fn()}
        onSettings={vi.fn()}
        onDropFolder={vi.fn()}
        notice={null}
      >
        {view}
      </Window>
    );
  }
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;

  it("puts focus in the view you pick: its target, else the view itself", () => {
    const { rerender } = render(shown("a", <button type="button">elsewhere</button>));
    expect(document.activeElement).toBe(screen.getByRole("main"));
    rerender(
      shown(
        NEEDS_YOU,
        <button type="button" data-view-focus>
          open card
        </button>,
      ),
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "open card" }));
  });

  it("skips a target in a view that steps aside, and focuses one a view draws late", async () => {
    const late = (rows: boolean) => (
      <>
        <div hidden>
          <textarea data-view-focus aria-label="hidden box" />
        </div>
        {rows && (
          <button type="button" data-view-focus>
            first row
          </button>
        )}
      </>
    );
    const { rerender } = render(shown("a", null));
    rerender(shown(HISTORY, late(false)));
    expect(document.activeElement).toBe(screen.getByRole("main"));
    rerender(shown(HISTORY, late(true)));
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first row" }));
  });

  it("says INSERT while you type, and Esc leaves the field for the view's target, back in NORMAL", async () => {
    render(
      shown(
        HISTORY,
        <>
          <input aria-label="Search" />
          <button type="button" data-view-focus>
            first row
          </button>
        </>,
      ),
    );
    const search = screen.getByRole("textbox", { name: "Search" });
    act(() => search.focus());
    await act(() => Promise.resolve());
    expect(mode()).toBe("INSERT");
    fireEvent.keyDown(search, { key: "Escape" });
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first row" }));
    expect(mode()).toBe("NORMAL");
  });

  it("leaves the message box for the view itself, but not when the field used Esc or sits in a sheet", () => {
    render(
      shown(
        "a",
        <>
          <textarea data-view-focus aria-label="Message Claude" />
          <input aria-label="Comment" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} />
          <div role="dialog">
            <input aria-label="Sheet field" />
          </div>
        </>,
      ),
    );
    for (const name of ["Comment", "Sheet field"]) {
      const field = screen.getByRole("textbox", { name });
      act(() => field.focus());
      fireEvent.keyDown(field, { key: "Escape" });
      expect(document.activeElement).toBe(field);
    }
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    act(() => box.focus());
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("walks the sidebar with j/k and the arrows, to its ends with gg and G", () => {
    render(shown("a", null));
    const nav = screen.getByRole("navigation", { name: "Sessions" });
    const row = (name: string) => within(nav).getByRole("button", { name: new RegExp(`^${name}`) });
    act(() => row("Needs you").focus());
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? window, { key });
    const at = () => document.activeElement?.textContent?.split("⌘")[0];
    press("j");
    expect(at()).toBe("New session");
    press("ArrowDown");
    press("j");
    expect(at()).toBe("kladler");
    press("k");
    press("ArrowUp");
    expect(at()).toBe("New session");
    press("G");
    expect(at()).toBe("History");
    press("g");
    press("g");
    expect(at()).toBe("Needs you0");
  });

  it("goes from the view itself to its list's first row, and leaves keys typed in a field alone", () => {
    render(
      shown(
        HISTORY,
        <>
          <input aria-label="Search" />
          <ul data-nav-list=".row">
            <li>
              <button type="button" className="row">
                one
              </button>
            </li>
            <li>
              <button type="button" className="row" disabled>
                busy
              </button>
            </li>
            <li>
              <button type="button" className="row">
                two
              </button>
            </li>
          </ul>
        </>,
      ),
    );
    const search = screen.getByRole("textbox", { name: "Search" });
    act(() => search.focus());
    expect(fireEvent.keyDown(search, { key: "j" })).toBe(true);
    act(() => screen.getByRole("main").focus());
    fireEvent.keyDown(screen.getByRole("main"), { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "one" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "one" }), { key: "j" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "two" }));
  });
});

describe("the Space leader", () => {
  /** The window with session "a" shown and spies for what the leader's keys do. */
  function leader(view: ReactNode = null, review: boolean | null = false) {
    const spies = {
      onSelect: vi.fn(),
      onNext: vi.fn(),
      onNew: vi.fn(),
      onReview: vi.fn(),
      onTheme: vi.fn(),
      onSettings: vi.fn(),
      onPalette: vi.fn(),
      onShortcuts: vi.fn(),
    };
    render(
      <Window
        mac={true}
        sessions={[entry("a", "kladler"), entry("b", "dotfiles")]}
        waiting={0}
        pulls={0}
        review={review}
        onRename={vi.fn()}
        onArchive={vi.fn()}
        selected="a"
        meters={null}
        setup={null}
        banner={null}
        onDropFolder={vi.fn()}
        notice={null}
        {...spies}
      >
        {view}
      </Window>,
    );
    return spies;
  }
  const at = () => document.activeElement ?? window;
  /** Space, then `key`, each where focus is; what the second keydown returned (false: it was prevented). */
  const space = (key: string, init: KeyboardEventInit = {}) => {
    fireEvent.keyDown(at(), { key: " " });
    return fireEvent.keyDown(at(), { key, ...init });
  };
  const panel = () => screen.queryByRole("region", { name: "Keys after Space" });
  const mode = () => screen.getByTitle(/Keyboard mode/).textContent;

  it("opens the panel at the view's foot with SPACE in the status bar, and the next key acts and closes it", () => {
    const spies = leader();
    expect(fireEvent.keyDown(at(), { key: " " })).toBe(false);
    expect(mode()).toBe("SPACE");
    const open = panel();
    expect(
      open &&
        within(open)
          .getAllByRole("heading")
          .map((h) => h.textContent),
    ).toEqual(["Go to", "Session", "Window", "More"]);
    expect(open?.textContent).toContain("pPull requests⇧⌘P");
    expect(fireEvent.keyDown(at(), { key: "n" })).toBe(false);
    expect(panel()).toBeNull();
    expect(mode()).toBe("NORMAL");
    space("p");
    space("y");
    space("o");
    space("2");
    expect(spies.onSelect.mock.calls).toEqual([[NEEDS_YOU], [PULLS], [HISTORY], [HOME], ["b"]]);
  });

  it("does the panel's other keys: the next card, a session, the window, the palette and every key", () => {
    const spies = leader();
    for (const key of ["j", "s", "r", "t", ",", "k"]) space(key);
    space("?", { shiftKey: true });
    expect(spies.onNext).toHaveBeenCalledOnce();
    expect(spies.onNew).toHaveBeenCalledOnce();
    expect(spies.onReview).toHaveBeenCalledWith(true);
    expect(spies.onTheme).toHaveBeenCalledOnce();
    expect(spies.onSettings).toHaveBeenCalledOnce();
    expect(spies.onPalette).toHaveBeenCalledOnce();
    expect(spies.onShortcuts).toHaveBeenCalledOnce();
  });

  it("closes with Esc, doing nothing, and passes a ⌘ key on", () => {
    const spies = leader();
    space("Escape");
    expect(panel()).toBeNull();
    fireEvent.keyDown(at(), { key: "n" });
    fireEvent.keyDown(at(), { key: " " });
    fireEvent.keyDown(at(), { key: "y", metaKey: true });
    expect(panel()).toBeNull();
    expect(spies.onSelect.mock.calls).toEqual([[HISTORY]]);
  });

  it("keeps the key after Space from the view's own keys", () => {
    leader();
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    space("j");
    window.removeEventListener("keydown", seen);
    expect(seen.mock.calls.map(([e]) => (e as KeyboardEvent).key)).toEqual([" "]);
  });

  it("leaves Space to a checkbox, a switch, a text field and a sheet", () => {
    leader(
      <>
        <input type="checkbox" aria-label="Viewed" />
        <button type="button" role="switch" aria-checked="false">
          Quiet
        </button>
        <input aria-label="Search" />
        <div role="dialog">
          <button type="button">In the sheet</button>
        </div>
      </>,
    );
    for (const el of [
      screen.getByRole("checkbox"),
      screen.getByRole("switch"),
      screen.getByRole("textbox"),
      screen.getByRole("button", { name: "In the sheet" }),
    ]) {
      act(() => el.focus());
      expect(fireEvent.keyDown(el, { key: " " })).toBe(true);
      expect(panel()).toBeNull();
    }
  });

  it("opens on a focused button without pressing it, since ↵ presses it", () => {
    const onClick = vi.fn();
    leader(
      <button type="button" onClick={onClick}>
        Open
      </button>,
    );
    const button = screen.getByRole("button", { name: "Open" });
    act(() => button.focus());
    expect(fireEvent.keyDown(button, { key: " " })).toBe(false);
    expect(panel()).not.toBeNull();
  });

  it("focuses the pane on the left or right with h and l: the sidebar, the chat column, the view", () => {
    leader(
      <section data-pane tabIndex={-1} aria-label="Chat">
        <textarea data-view-focus aria-label="Message Claude" />
      </section>,
    );
    const chat = screen.getByLabelText("Chat");
    const main = screen.getByRole("main");
    act(() => main.focus());
    space("h");
    expect(document.activeElement).toBe(chat);
    space("h");
    expect(document.activeElement?.textContent).toMatch(/^kladler/);
    space("h");
    expect(document.activeElement?.textContent).toMatch(/^kladler/);
    space("l");
    expect(document.activeElement).toBe(chat);
    space("l");
    expect(document.activeElement).toBe(main);
    space("l");
    expect(document.activeElement).toBe(main);
  });

  it("goes from the sidebar straight to the view's target where there is no chat column", () => {
    leader(
      <button type="button" data-view-focus>
        first row
      </button>,
    );
    space("h");
    expect(document.activeElement?.textContent).toMatch(/^kladler/);
    space("l");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "first row" }));
  });

  it("focuses the message box with m, and from the Review tab goes back to the session", () => {
    const chat = (
      <div data-pane>
        <textarea data-view-focus aria-label="Message Claude" />
      </div>
    );
    leader(chat);
    act(() => screen.getByRole("main").focus());
    space("m");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Message Claude" }));
    cleanup();
    // Under the Review tab the session's view, message box and all, is hidden.
    const spies = leader(<div hidden>{chat}</div>, true);
    space("m");
    expect(spies.onReview).toHaveBeenCalledWith(false);
  });
});

describe("a session row's status", () => {
  it("puts what needs you before a running turn", () => {
    const question = { id: "q", kind: "question" as const, questions: [] };
    expect(statusOf({ ...idle, busy: true, cards: [question] })).toEqual({ ring: "waiting", status: "Question" });
    expect(statusOf({ ...idle, busy: true, inbox: [{}] })).toEqual({ ring: "waiting", status: "Screen" });
    expect(statusOf({ ...idle, busy: true })).toEqual({ ring: "working", status: "Working" });
    expect(statusOf({ ...idle, stopped: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf({ ...idle, connected: false })).toEqual({ ring: "idle", status: "Connecting" });
    expect(statusOf({ ...idle, connected: false, unreachable: true })).toEqual({ ring: "idle", status: "Stopped" });
    expect(statusOf(idle)).toEqual({ ring: "idle", status: "Idle" });
  });

  it("says how long in the largest whole unit", () => {
    expect([59_000, 120_000, 3 * 3_600_000 + 5, 26 * 3_600_000].map(ageOf)).toEqual(["now", "2m", "3h", "1d"]);
  });

  it("names the session by the name it was given, else what it is about, else its folder", () => {
    const cwd = "/Users/snuffish/Projects/kladler";
    expect(nameOf({ cwd, title: "Payments", task: "Fix sheet height" })).toBe("Payments");
    expect(nameOf({ cwd, task: "Fix sheet height" })).toBe("Fix sheet height");
    expect(nameOf({ cwd })).toBe("kladler");
  });

  it("shortens the home folder to ~", () => {
    expect(folderName("/Users/snuffish/Projects/kladler")).toBe("kladler");
    expect(shortPath("/Users/snuffish/Projects/kladler")).toBe("~/Projects/kladler");
    expect(shortPath("/home/snuffish")).toBe("~");
    expect(shortPath("/srv/app")).toBe("/srv/app");
  });
});

describe("a row from main's process state", () => {
  it("says Starting or Stopped from the process before the session's own state", () => {
    const busy = { ...idle, busy: true };
    expect(rowStatus("starting", busy)).toEqual({ ring: "idle", status: "Starting" });
    expect(rowStatus("stopped", busy)).toEqual({ ring: "idle", status: "Stopped" });
    expect(rowStatus("running", busy)).toEqual({ ring: "working", status: "Working" });
  });
});
