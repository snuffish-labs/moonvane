// @vitest-environment jsdom

import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindKeys } from "../../helpers/bind-keys.js";
import { withHighlights } from "../../helpers/highlights.js";
import { rightClick } from "../../helpers/right-click.js";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";
import { ChatColumn } from "../../../src/renderer/chat/ChatColumn.js";
import { SessionView, templatesOf } from "../../../src/renderer/session/SessionView.js";
import { SessionClient, type SessionSocket } from "../../../src/renderer/session/session-client.js";
import { SURFACE_EVENTS } from "../../../src/renderer/session/surface-store.js";
import { dispatchSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { StageTemplates } from "../../../src/renderer/templates/StageTemplates.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { keyText } from "../../../src/shared/key-map.js";
import type { Shelves, Template, TemplateRef, WorktreeShelf } from "../../../src/shared/templates.js";

afterEach(cleanup);

const SHOP = "/work/shop-web";
const template = (file: string, name: string, when: string | null = null): Template => ({
  ...{ file, name, when, told: true, used: null, changed: 1, problem: null },
});
const SOURCES: Record<string, string> = {
  "late-orders-by-week.kdl":
    '# $data: {"note":"9 late on Wednesday"}\nsurface "late" title="Late orders" { code value=$data.note }',
  "how-an-order-ships.kdl": 'surface "ships" title="How an order ships" { text "Packed, then sent" }',
  "refund-reasons.kdl": 'surface "refunds" title="Refund reasons" { text "Damaged in the post" }',
  "store-map.kdl": 'surface "map" title="Store map" { sandbox "<script>parent.ran = true</script>" label="A map" }',
};
const listed = (trusted = true): Shelves => ({
  own: [
    template("refund-reasons.kdl", "Refund reasons", "Why orders were refunded."),
    template("store-map.kdl", "Store map"),
  ],
  ownProblem: null,
  projects: [
    {
      ...{ folder: SHOP, trusted, macros: [], tokens: [], problems: [] },
      templates: trusted
        ? [
            template("late-orders-by-week.kdl", "Late orders by week", "Shipped and late orders a day as bars."),
            template("how-an-order-ships.kdl", "How an order ships", "The steps from cart to doorstep."),
            { ...template("broken.kdl", "broken.kdl"), problem: { message: "Unknown primitive", line: 1, col: 1 } },
          ]
        : [],
    },
  ],
});

function bridge(shelves = listed()) {
  return {
    list: vi.fn(async () => shelves),
    read: vi.fn(async (at: TemplateRef, _alone?: boolean) => SOURCES[at.file] ?? ""),
    used: vi.fn(async (_at: TemplateRef) => undefined),
    onChange: vi.fn((_fn: () => void) => () => undefined),
  };
}

function tab(given: { shelves?: Shelves; cwd?: string; send?: ((message: string) => void) | null } = {}) {
  const templates = bridge(given.shelves);
  const send = given.send === null ? undefined : (given.send ?? vi.fn());
  const startNew = vi.fn(async (_message: string) => undefined);
  const onUsed = vi.fn();
  const onLibrary = vi.fn();
  const onEdit = vi.fn(async (_at: TemplateRef) => undefined);
  renderInApp(<StageTemplates {...{ templates, cwd: given.cwd ?? SHOP, send, startNew, onEdit, onLibrary, onUsed }} />);
  return { templates, send, startNew, onEdit, onLibrary, onUsed };
}

const card = (name: string) => screen.findByRole("group", { name });
const names = () => screen.getAllByRole("group").map((c) => c.getAttribute("aria-label"));

describe("the stage's Templates tab", () => {
  it("lists the project's templates and your own as cards with a picture, and leaves out one with an error", async () => {
    const { templates } = tab();
    await card("Late orders by week");
    expect(names()).toEqual(["Late orders by week", "How an order ships", "Refund reasons", "Store map"]);
    expect(screen.getByRole("region", { name: "shop-web" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Yours, in every project" })).toBeTruthy();
    // The picture is the surface itself, drawn with the example data its file begins with.
    expect(await within(await card("Late orders by week")).findByText("9 late on Wednesday")).toBeTruthy();
    expect(templates.read).not.toHaveBeenCalledWith(expect.objectContaining({ file: "broken.kdl" }), true);
  });

  it("shows the newest list, also when an older one answers after it", async () => {
    const answers: ((shelves: Shelves) => void)[] = [];
    let changed = () => undefined as undefined;
    const templates = {
      ...bridge(),
      list: () => new Promise<Shelves>((resolve) => void answers.push(resolve)),
      onChange: (fn: () => void) => {
        changed = () => void fn();
        return () => undefined;
      },
    };
    const does = { send: vi.fn(), startNew: undefined, onEdit: undefined, onLibrary: undefined, onUsed: vi.fn() };
    renderInApp(<StageTemplates {...{ templates, cwd: SHOP, ...does }} />);
    act(() => changed());
    await act(async () => answers[1]?.(listed()));
    await act(async () => answers[0]?.({ ...listed(), projects: [] }));
    expect(names()).toContain("Late orders by week");
  });

  it("goes to the whole Library from beside the filter, with the Library's key on the button", async () => {
    const { onLibrary } = tab();
    const button = screen.getByRole("button", { name: /^Whole Library/ });
    expect(button.querySelector("kbd")?.textContent).toBe(keyText(DEFAULT_KEYS["window.library"], false));
    bindKeys({ "window.library": "F9" });
    expect(button.querySelector("kbd")?.textContent).toBe("F9");
    fireEvent.click(button);
    expect(onLibrary).toHaveBeenCalledOnce();
  });

  it("draws a card again when its kit's macros change, which its picture has in it", async () => {
    const shelves = listed();
    const { templates } = tab({ shelves });
    const reads = () => templates.read.mock.calls.filter(([at]) => at.file === "late-orders-by-week.kdl").length;
    await waitFor(() => expect(reads()).toBe(1));
    const again = templates.onChange.mock.calls[0]?.[0];
    act(() => again?.());
    await waitFor(() => expect(templates.list).toHaveBeenCalledTimes(2));
    expect(reads()).toBe(1);
    const projects = shelves.projects.map((p) => ({ ...p, macrosSource: 'define "note" { text "Hi" }' }));
    templates.list.mockResolvedValue({ ...shelves, projects });
    act(() => again?.());
    await waitFor(() => expect(reads()).toBe(2));
  });

  it("filters by name and by when to use it, and says when nothing matches", async () => {
    tab();
    await card("Late orders by week");
    const filter = screen.getByRole("searchbox", { name: "Filter templates" });
    fireEvent.change(filter, { target: { value: "REFUNDED" } });
    expect(names()).toEqual(["Refund reasons"]);
    fireEvent.change(filter, { target: { value: "order" } });
    expect(names()).toEqual(["Late orders by week", "How an order ships", "Refund reasons"]);
    fireEvent.change(filter, { target: { value: "gift cards" } });
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText("No template matches “gift cards”.")).toBeTruthy();
  });

  it("uses the pointed template in this session with Enter or its button, and counts the use", async () => {
    const { templates, send, onUsed } = tab();
    const first = await card("Late orders by week");
    // The first card is the pointed one, and the only one with buttons.
    expect(screen.getAllByRole("button", { name: /^Use here/ })).toHaveLength(1);
    fireEvent.keyDown(first, { key: "Enter" });
    await waitFor(() => expect(onUsed).toHaveBeenCalledTimes(1));
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining("Its source is the file `.moonvane/surfaces/late-orders-by-week.kdl` in this folder"),
    );
    expect(templates.used).toHaveBeenCalledWith({ shelf: "project", folder: SHOP, file: "late-orders-by-week.kdl" });
    // The arrows move through the cards, and the buttons go along.
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement ?? first, { key: "ArrowDown" });
    const refunds = await card("Refund reasons");
    expect(document.activeElement).toBe(refunds);
    fireEvent.click(within(refunds).getByRole("button", { name: /^Use here/ }));
    await waitFor(() => expect(templates.used).toHaveBeenCalledWith({ shelf: "own", file: "refund-reasons.kdl" }));
    expect(send).toHaveBeenLastCalledWith(expect.stringContaining('text "Damaged in the post"'));
  });

  it("has a right-click menu on a card, which also uses it in a new session", async () => {
    const { templates, startNew, onUsed } = tab();
    const menu = await rightClick(await card("How an order ships"), /How an order ships/);
    expect(menu.rows).toEqual(["Use here↵", "Use in a new session", "Edit"]);
    menu.pick(/Use in a new session/);
    await waitFor(() => expect(templates.used).toHaveBeenCalledTimes(1));
    expect(startNew.mock.calls[0]?.[0]).toContain("Start a surface from my template “How an order ships”.");
    // This session's stage stays on the templates: nothing comes to it.
    expect(onUsed).not.toHaveBeenCalled();
  });

  it("opens a template to change it from its menu, and says why it couldn't", async () => {
    const { onEdit } = tab();
    onEdit.mockRejectedValueOnce(new Error("There is no template `how-an-order-ships.kdl`"));
    const menu = await rightClick(await card("How an order ships"), /How an order ships/);
    menu.pick(/^Edit/);
    expect(onEdit).toHaveBeenCalledWith({ shelf: "project", folder: SHOP, file: "how-an-order-ships.kdl" });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't open How an order ships to change it: There is no template `how-an-order-ships.kdl`",
    );
  });

  it("never runs a drawing with code for a picture, and says why the card has none", async () => {
    tab();
    const map = await card("Store map");
    expect(await within(map).findByText(/A drawing with code\. It runs when you use the template/)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    expect(map.textContent).not.toContain("A map");
  });

  it("reads nothing of a project whose trust isn't remembered, and says so", async () => {
    const { templates } = tab({ shelves: listed(false) });
    await card("Refund reasons");
    expect(names()).toEqual(["Refund reasons", "Store map"]);
    expect(screen.getByText(/The templates of shop-web aren't read/)).toBeTruthy();
    expect(templates.read).not.toHaveBeenCalledWith(expect.objectContaining({ shelf: "project" }), true);
  });

  it("says why nothing was used when the session takes no message, or the use failed", async () => {
    tab({ send: null });
    expect(
      within(await card("Late orders by week")).getByRole<HTMLButtonElement>("button", { name: /^Use here/ }).disabled,
    ).toBe(true);
    expect(screen.getByText(/This session takes no message now/)).toBeTruthy();
    cleanup();
    const { templates } = tab({
      send: () => {
        throw new Error("The session has ended");
      },
    });
    fireEvent.keyDown(await card("Late orders by week"), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't use Late orders by week: The session has ended",
    );
    expect(templates.used).not.toHaveBeenCalled();
  });
});

const TREE = "/profile/worktrees/shop-web-1a2b3c4d/late-orders";
const ships = template("how-an-order-ships.kdl", "How an order ships", "The steps from cart to doorstep.");
/** The shelves for a session in a worktree of the shop, which has `here` itself, and the shop's folder `theirs`. */
function inTree(given: { here: Template[]; theirs: Template[] } & Partial<WorktreeShelf>): Shelves {
  const { here, theirs, ...more } = given;
  const kit = { trusted: true, macros: [], tokens: [], problems: [] };
  const tree = { repository: SHOP, checkout: SHOP, branch: "late-orders", shared: [], behind: [] };
  return {
    own: [template("refund-reasons.kdl", "Refund reasons")],
    ownProblem: null,
    projects: [{ ...kit, folder: SHOP, templates: theirs }],
    worktree: { ...kit, ...tree, folder: TREE, templates: here, ...more },
  };
}
/** Each group of the tab: its heading, the line under it, and its cards. */
const groups = () =>
  screen.getAllByRole("region").map((region) => ({
    title: region.getAttribute("aria-label"),
    says: region.querySelector(":scope > p")?.textContent ?? null,
    cards: within(region)
      .getAllByRole("group")
      .map((c) => c.getAttribute("aria-label")),
  }));

describe("the Templates tab of a session in a worktree", () => {
  const late = template("late-orders-by-week.kdl", "Late orders by week");

  it("has what only the branch has in a group of its own, then the repository's, then yours", async () => {
    const map = template("store-map.kdl", "Store map");
    const { templates } = tab({
      cwd: TREE,
      shelves: inTree({ here: [late, ships], theirs: [ships, map], shared: [ships.file] }),
    });
    await card("Late orders by week");
    expect(templates.list).toHaveBeenCalledWith(TREE);
    expect(groups()).toEqual([
      {
        title: "Only on late-orders",
        says: "Other shop-web sessions get it once late-orders is merged.",
        cards: ["Late orders by week"],
      },
      { title: "shop-web", says: null, cards: ["How an order ships", "Store map"] },
      { title: "Yours, in every project", says: null, cards: ["Refund reasons"] },
    ]);
    // A drawing with code there is code there too.
    expect(await within(await card("Store map")).findByText(/A drawing with code\./)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("has no such group, and no line, when the repository's folder has all the worktree has", async () => {
    tab({
      cwd: TREE,
      shelves: inTree({ here: [late, ships], theirs: [late, ships], shared: [late.file, ships.file] }),
    });
    await card("Late orders by week");
    expect(groups().map(({ title, says }) => [title, says])).toEqual([
      ["shop-web", null],
      ["Yours, in every project", null],
    ]);
  });

  it("shows one that differs between the two once, as the branch has it, also under another file name", async () => {
    const renamed = { ...ships, file: "shipping.kdl" };
    const { templates } = tab({ cwd: TREE, shelves: inTree({ here: [late, renamed], theirs: [late, ships] }) });
    await card("Late orders by week");
    expect(groups().slice(0, -1)).toEqual([
      {
        title: "Only on late-orders",
        says: "Other shop-web sessions get them once late-orders is merged.",
        cards: ["Late orders by week", "How an order ships"],
      },
    ]);
    await waitFor(() =>
      expect(templates.read).toHaveBeenCalledWith(expect.objectContaining({ file: late.file }), true),
    );
    expect(templates.read).not.toHaveBeenCalledWith(expect.objectContaining({ folder: SHOP }), true);
  });

  it("has the repository's version of one that is only behind, and none that the repository deleted", async () => {
    const map = template("store-map.kdl", "Store map");
    const behind = [ships.file, map.file];
    const { templates } = tab({ cwd: TREE, shelves: inTree({ here: [late, ships, map], theirs: [ships], behind }) });
    await card("Late orders by week");
    expect(
      groups()
        .slice(0, -1)
        .map((group) => [group.title, group.cards]),
    ).toEqual([
      ["Only on late-orders", ["Late orders by week"]],
      ["shop-web", ["How an order ships"]],
    ]);
    await waitFor(() => expect(templates.read).toHaveBeenCalledWith(expect.objectContaining({ folder: SHOP }), true));
  });

  it("has the repository's version of one that is behind beside the branch's other one of that name", async () => {
    const second = { ...ships, file: "how-an-order-ships-2.kdl" };
    tab({ cwd: TREE, shelves: inTree({ here: [ships, second], theirs: [ships], behind: [ships.file] }) });
    await screen.findByRole("region", { name: "shop-web" });
    expect(
      groups()
        .slice(0, -1)
        .map((group) => [group.title, group.cards]),
    ).toEqual([
      ["Only on late-orders", ["How an order ships"]],
      ["shop-web", ["How an order ships"]],
    ]);
  });

  it("has no Edit for one that only the branch has, which gets no draft", async () => {
    tab({ cwd: TREE, shelves: inTree({ here: [late, ships], theirs: [ships], shared: [ships.file] }) });
    const ours = await rightClick(await card("Late orders by week"), /Late orders by week/);
    expect(ours.rows).toEqual(["Use here↵", "Use in a new session"]);
    const shared = await rightClick(await card("How an order ships"), /How an order ships/);
    expect(shared.rows).toContain("Edit");
  });

  it("names the worktree when it is on no branch", async () => {
    tab({ cwd: TREE, shelves: inTree({ here: [late, ships], theirs: [ships], shared: [ships.file], branch: null }) });
    await card("Late orders by week");
    expect(groups()[0]).toMatchObject({
      title: "Only in this worktree",
      says: "Other shop-web sessions get it once it is merged.",
    });
  });

  it("uses one from the file where the worktree has it, and puts one it lacks in the message", async () => {
    const { send, templates } = tab({ cwd: TREE, shelves: inTree({ here: [late], theirs: [ships] }) });
    fireEvent.keyDown(await card("Late orders by week"), { key: "Enter" });
    await waitFor(() =>
      expect(templates.used).toHaveBeenCalledWith({ shelf: "project", folder: TREE, file: late.file }),
    );
    expect(send).toHaveBeenLastCalledWith(
      expect.stringContaining(`\`.moonvane/surfaces/${late.file}\` in this folder`),
    );
    (await rightClick(await card("How an order ships"), /How an order ships/)).pick(/Use here/);
    await waitFor(() =>
      expect(templates.used).toHaveBeenCalledWith({ shelf: "project", folder: SHOP, file: ships.file }),
    );
    expect(send).toHaveBeenLastCalledWith(expect.stringContaining('text "Packed, then sent"'));
  });

  it("changes one that both have where the repository has it, and none that only the branch has", async () => {
    const shelves = inTree({ here: [late, ships], theirs: [late], shared: [late.file] });
    const { onEdit } = tab({ cwd: TREE, shelves });
    (await rightClick(await card("Late orders by week"), /Late orders by week/)).pick(/^Edit/);
    expect(onEdit).toHaveBeenCalledWith({ shelf: "project", folder: SHOP, file: late.file });
    const menu = await rightClick(await card("How an order ships"), /How an order ships/);
    expect(menu.rows).not.toContain("Edit");
  });

  it("says which of the two isn't read, and reads nothing there", async () => {
    const { templates } = tab({ cwd: TREE, shelves: inTree({ here: [], theirs: [ships], trusted: false }) });
    await card("How an order ships");
    expect(screen.getByText(/The templates of shop-web @ late-orders aren't read/)).toBeTruthy();
    expect(screen.queryByText(/The templates of shop-web aren't read/)).toBeNull();
    await waitFor(() => expect(templates.read).toHaveBeenCalledWith(expect.objectContaining({ folder: SHOP }), true));
    expect(templates.read).not.toHaveBeenCalledWith(expect.objectContaining({ folder: TREE }), true);
  });

  it("tells the two apart when neither is read and the worktree is on no branch", async () => {
    const shelves = inTree({ here: [], theirs: [], trusted: false, branch: null });
    tab({
      cwd: TREE,
      shelves: { ...shelves, projects: shelves.projects.map((project) => ({ ...project, trusted: false })) },
    });
    expect(await screen.findByText(/The templates of this worktree aren't read/)).toBeTruthy();
    expect(screen.getByText(/The templates of shop-web aren't read/)).toBeTruthy();
  });

  it("goes to the Library only while that has something: the branch's own aren't in it", async () => {
    tab({ cwd: TREE, shelves: { ...inTree({ here: [late], theirs: [] }), own: [] } });
    await card("Late orders by week");
    expect(screen.queryByRole("button", { name: /^Whole Library/ })).toBeNull();
    cleanup();
    const kit = { folder: SHOP, trusted: true, templates: [], tokens: [], problems: [] };
    const macros = [{ name: "stat", params: ["value"] }];
    tab({ cwd: TREE, shelves: { ...inTree({ here: [late], theirs: [] }), own: [], projects: [{ ...kit, macros }] } });
    await card("Late orders by week");
    expect(screen.getByRole("button", { name: /^Whole Library/ })).toBeTruthy();
    cleanup();
    // Your drafts are in it too.
    tab({ cwd: TREE, shelves: { ...inTree({ here: [late], theirs: [] }), own: [], hasDrafts: true } });
    await card("Late orders by week");
    expect(screen.getByRole("button", { name: /^Whole Library/ })).toBeTruthy();
    cleanup();
    tab({ cwd: TREE, shelves: inTree({ here: [late], theirs: [] }) });
    await card("Late orders by week");
    expect(screen.getByRole("button", { name: /^Whole Library/ })).toBeTruthy();
  });

  it("keeps a worktree template with a mistake in the branch's group, and asks Claude to fix it", async () => {
    const broken: Template = {
      ...template("refund-summary.kdl", "Refund summary"),
      problem: { message: "Expected '}' before end of surface", line: 4, col: 12 },
    };
    const { send, templates, onUsed } = tab({
      cwd: TREE,
      shelves: inTree({ here: [late, broken], theirs: [ships] }),
    });
    const brokenCard = await card("Refund summary");
    expect(groups().slice(0, 2)).toEqual([
      {
        title: "Only on late-orders",
        says: "Other shop-web sessions get them once late-orders is merged.",
        cards: ["Late orders by week", "Refund summary"],
      },
      { title: "shop-web", says: null, cards: ["How an order ships"] },
    ]);
    expect(within(brokenCard).getByText("Has a mistake")).toBeTruthy();
    expect(within(brokenCard).getByText("Line 4, column 12: Expected '}' before end of surface")).toBeTruthy();
    expect(templates.read).not.toHaveBeenCalledWith(expect.objectContaining({ file: "refund-summary.kdl" }), true);
    const fixButton = within(brokenCard).getByRole("button", { name: /^Ask Claude to fix it/ });
    fireEvent.click(fixButton);
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining("Fix the surface template “Refund summary” in `.moonvane/surfaces/refund-summary.kdl`"),
    );
    expect(send).toHaveBeenCalledWith(
      expect.stringContaining("on line 4, column 12: Expected '}' before end of surface"),
    );
    expect(onUsed).not.toHaveBeenCalled();
    // Right-click menu has Ask Claude to fix it alone.
    const menu = await rightClick(brokenCard, /Refund summary/);
    expect(menu.rows).toEqual(["Ask Claude to fix it↵"]);
  });

  it("shows a branch's broken template even when it is the only one, and hides one already broken in the repository", async () => {
    const branchBroken: Template = {
      ...template("refund-summary.kdl", "Refund summary"),
      problem: { message: "Unexpected token", line: 2, col: null },
    };
    const repoBroken: Template = {
      ...template("broken.kdl", "broken.kdl"),
      problem: { message: "Unknown primitive", line: 1, col: 1 },
    };
    const shelves: Shelves = {
      ...inTree({ here: [branchBroken, repoBroken], theirs: [repoBroken] }),
      own: [],
    };
    tab({ cwd: TREE, shelves, send: null });
    const only = await card("Refund summary");
    expect(names()).toEqual(["Refund summary"]);
    expect(screen.queryByText(/No templates yet/)).toBeNull();
    expect(within(only).getByRole<HTMLButtonElement>("button", { name: /^Ask Claude to fix it/ }).disabled).toBe(true);
  });

  it("shows a template broken on the branch once, in the branch's group, and reports a failed fix ask", async () => {
    const brokeIt: Template = {
      ...template("how-an-order-ships.kdl", "How an order ships"),
      problem: { message: "Expected '}'", line: 3, col: 1 },
    };
    tab({
      cwd: TREE,
      shelves: inTree({ here: [brokeIt], theirs: [ships] }),
      send: () => {
        throw new Error("The session has ended");
      },
    });
    const brokenCard = await card("How an order ships");
    expect(groups().slice(0, 1)).toEqual([
      {
        title: "Only on late-orders",
        says: "Other shop-web sessions get it once late-orders is merged.",
        cards: ["How an order ships"],
      },
    ]);
    // Not duplicated under shop-web.
    expect(screen.queryByRole("region", { name: "shop-web" })).toBeNull();
    fireEvent.click(within(brokenCard).getByRole("button", { name: /^Ask Claude to fix it/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't ask Claude to fix How an order ships: The session has ended",
    );
  });
});

describe("a session's stage", () => {
  it("has a Templates tab after its surfaces, and using one there says it in the session", async () => {
    const sent: string[] = [];
    const socket: SessionSocket = {
      ...{ readyState: 1, send: (text) => sent.push(text), close: () => undefined },
      ...{ onopen: null, onmessage: null, onclose: null, onerror: null },
    };
    const client = new SessionClient(() => socket);
    client.open();
    socket.onopen?.();
    client.handleInbound({
      ...{ type: "hello", threadId: "t1", auth: "subscription", busy: false, stopped: false, cards: [], messages: [] },
    });
    const open = (source: string, at: number) => {
      const { surface } = parseAndValidateSurface(source);
      if (!surface) throw new Error("The test's surface has an error");
      const value = {
        ...{ id: surface.id, rev: 1, surface, summary: extractSurfaceSummary(surface), data: {} },
        ...{ asker: { kind: "main" as const }, openedAt: at },
      };
      client.handleInbound({
        ...{ type: "chunk", chunk: { type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value, timestamp: at } },
      });
    };
    open('surface "ships" title="How an order ships" wait=false { text "Hi" }', 1);
    const templates = bridge();
    render(
      <SessionView
        sessionId="s1"
        client={client}
        visible
        cwd={SHOP}
        templates={templates}
        onReview={() => undefined}
        starting={() => null}
        chat={(props) => (
          <ChatColumn
            empty={{ cwd: SHOP, read: () => new Promise(() => {}), onReview: vi.fn(), onContinue: vi.fn() }}
            {...props}
            onReview={() => undefined}
            handoff={undefined}
            onOpenHandoff={() => undefined}
            askPhase={async () => ""}
            watchPhases={() => () => undefined}
            follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
            watchWaits={() => () => undefined}
            onWriteHandoff={() => undefined}
            onReviewPlan={() => undefined}
            onAsked={() => undefined}
            onItsOwn={false}
            onStop={() => undefined}
          />
        )}
      />,
    );
    const tabs = () => screen.getAllByRole("tab").map((t) => [t.textContent, t.getAttribute("aria-selected")]);
    expect(tabs()).toEqual([
      ["How an order ships", "true"],
      ["Templates", "false"],
    ]);
    // Find reads the surface. The templates are no part of the session, so their tab leaves nothing out.
    withHighlights();
    act(() => void fireEvent.keyDown(document.body, { key: "f", ctrlKey: true }));
    const field = await screen.findByRole("textbox", { name: "Find" });
    await act(async () => fireEvent.change(field, { target: { value: "Hi" } }));
    await waitFor(() => expect(document.querySelector(".kd-find-count")?.textContent).toMatch(/^1 of /));
    expect(document.querySelector(".kd-find")?.textContent).not.toContain("searched");
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
    expect(tabs()[1]).toEqual(["Templates", "true"]);
    // A key or a link that goes to a surface shows it, not the templates over it.
    act(() => dispatchSurfaceCommand({ kind: "show-surface", id: "ships" }, "s1"));
    expect(tabs()[0]).toEqual(["How an order ships", "true"]);
    fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
    // So does a surface that starts to wait for an answer, while the user is in the window.
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    act(() => open('surface "carrier" title="Which carrier" wait=true { text "Pick one" }', 2));
    await waitFor(() => expect(tabs()[1]).toEqual(["Which carrier", "true"]));
    fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
    fireEvent.keyDown(await card("Late orders by week"), { key: "Enter" });
    await waitFor(() => expect(templates.used).toHaveBeenCalledTimes(1));
    const said = sent
      .map((s) => JSON.parse(s) as { type: string; text?: string })
      .find((m) => m.text?.includes("template"));
    expect(said?.text).toContain("Start a surface from my template “Late orders by week”.");
    // The stage is back on its surfaces, where what Claude opens from the template comes.
    await waitFor(() => expect(tabs().map(([, front]) => front)).toEqual(["false", "true", "false"]));
  });

  it("opens Templates before any surface exists via /templates, filters, toggles off, and closes on Hide", async () => {
    expect(templatesOf("/templates")).toBe("");
    expect(templatesOf("  /templates   late orders ")).toBe("late orders");
    expect(templatesOf("/template")).toBeNull();
    expect(templatesOf("use /templates")).toBeNull();

    const sent: string[] = [];
    const socket: SessionSocket = {
      ...{ readyState: 1, send: (text) => sent.push(text), close: () => undefined },
      ...{ onopen: null, onmessage: null, onclose: null, onerror: null },
    };
    const client = new SessionClient(() => socket);
    client.open();
    socket.onopen?.();
    client.handleInbound({
      ...{ type: "hello", threadId: "t1", auth: "subscription", busy: false, stopped: false, cards: [], messages: [] },
    });
    const templates = bridge();
    render(
      <SessionView
        sessionId="s2"
        client={client}
        visible
        cwd={SHOP}
        templates={templates}
        onReview={() => undefined}
        starting={() => null}
        chat={(props) => (
          <ChatColumn
            empty={{ cwd: SHOP, read: () => new Promise(() => {}), onReview: vi.fn(), onContinue: vi.fn() }}
            {...props}
            onReview={() => undefined}
            handoff={undefined}
            onOpenHandoff={() => undefined}
            askPhase={async () => ""}
            watchPhases={() => () => undefined}
            follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
            watchWaits={() => () => undefined}
            onWriteHandoff={() => undefined}
            onReviewPlan={() => undefined}
            onAsked={() => undefined}
            onItsOwn={false}
            onStop={() => undefined}
          />
        )}
      />,
    );

    // No stage yet.
    expect(screen.queryByRole("tabpanel", { name: "Templates" })).toBeNull();

    // Typing `/templates late` opens the Templates tab directly and pre-fills Filter without sending to Claude.
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    fireEvent.change(box, { target: { value: "/templates late" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await card("Late orders by week");
    expect(sent).toEqual([]);
    expect((screen.getByRole("searchbox", { name: "Filter templates" }) as HTMLInputElement).value).toBe("late");
    expect(names()).toEqual(["Late orders by week"]);

    // Toggling Templates off closes the stage cleanly (no orphan Show stage button).
    act(() => dispatchSurfaceCommand({ kind: "toggle-templates" }, "s2"));
    expect(screen.queryByRole("tabpanel", { name: "Templates" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show stage" })).toBeNull();

    // Reopening via toggle-templates, then clicking Hide stage closes it back to full-width chat too.
    act(() => dispatchSurfaceCommand({ kind: "toggle-templates" }, "s2"));
    await card("Late orders by week");
    fireEvent.click(screen.getByRole("button", { name: "Hide stage" }));
    expect(screen.queryByRole("tabpanel", { name: "Templates" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show stage" })).toBeNull();

    // Opening with `/templates` clears the filter and Use here sends to Claude and closes the empty stage.
    fireEvent.change(box, { target: { value: "/templates" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await card("How an order ships");
    expect((screen.getByRole("searchbox", { name: "Filter templates" }) as HTMLInputElement).value).toBe("");
    fireEvent.keyDown(await card("Late orders by week"), { key: "Enter" });
    await waitFor(() => expect(templates.used).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("tabpanel", { name: "Templates" })).toBeNull());
  });
});
