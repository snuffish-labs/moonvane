// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { FOLDER } from "../../../src/renderer/example/demo-data.js";
import { libraryShelves } from "../../../src/renderer/example/library-data.js";
import { LibraryView } from "../../../src/renderer/library/LibraryView.js";
import { LIBRARY_START, type LibraryAt } from "../../../src/renderer/library/place.js";
import { SessionViews } from "../../../src/renderer/session/session-views.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { TemplatesBridge } from "../../../src/shared/ipc.js";
import type { ProjectShelf, Template } from "../../../src/shared/templates.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { pressKey } from "../../helpers/press-key.js";
import { rightClick } from "../../helpers/right-click.js";
import { renderInApp, withCodeDrawings } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";

// As the window does for every view.
beforeAll(keepFocus);
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "moonvane");
});

const NOW = Date.UTC(2026, 11, 31, 12);
const nothing: BridgeData = { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
type Kept = NonNullable<BridgeData["templates"]>;

/** The example's bridge with the Library's shelves, changed by `change` first. */
function bridgeWith(change: (kept: Kept) => Kept = (kept) => kept): TemplatesBridge {
  installBridge({ ...nothing, templates: change(libraryShelves(NOW)) });
  return window.moonvane.templates;
}

const onSettings = vi.fn();
const inNew = vi.fn();
const notice = vi.fn();
type Last = ComponentProps<typeof LibraryView>["use"]["last"];

/** The Library, kept where you go in it, as the window does. */
function Library(props: { templates: TemplatesBridge; from?: LibraryAt; last?: Last }) {
  const { templates, from = LIBRARY_START, last } = props;
  const [at, setAt] = useState(from);
  return (
    <LibraryView
      {...{ templates, at, onSettings }}
      mac={false}
      now={NOW}
      onAt={setAt}
      use={{ inNew, last, notice }}
      maker={{
        ...{ drafts: window.moonvane.templateDrafts, views: new SessionViews(), folder: FOLDER, notice },
        ...{ pickFolder: async () => null, onSession: vi.fn(), keyOf: () => undefined },
      }}
    />
  );
}

async function open(templates = bridgeWith(), codeDrawings = true, last?: Last) {
  renderInApp(<Library templates={templates} last={last} />, { settings: withCodeDrawings(codeDrawings) });
  await screen.findByRole("region", { name: "Library" });
  await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
  return templates;
}

const row = (name: string) => screen.getByRole("button", { name });
const panel = () => screen.getByRole("complementary", { name: "Template" });
const titles = () => [...document.querySelectorAll(".kd-list-title, .kd-library-card-name")].map((t) => t.textContent);
const shelf = (name: RegExp) => screen.getByRole("radio", { name });
const key = (name: string) => act(() => pressKey(name, document.activeElement ?? document.body, { mac: false }));

/** A project's shelf with one more template, or as `over` says. */
const withProject =
  (over: Partial<ProjectShelf>, sources: Record<string, string> = {}) =>
  (kept: Kept): Kept => ({
    shelves: {
      ...kept.shelves,
      projects: kept.shelves.projects.map((p) => ({ ...p, ...over })),
    },
    sources: { ...kept.sources, ...sources },
  });

const one = (file: string, name: string, over: Partial<Template> = {}): Template => ({
  ...{ file, name, when: null, told: true, changed: NOW, used: null, problem: null },
  ...over,
});

describe("the Library", () => {
  it("lists each shelf's templates with what they are for and when they were used, the first whole beside them", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "shop-web, 3" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Yours, in every project, 2" })).toBeTruthy();
    expect(titles()).toEqual([
      "Late orders by week",
      "How an order ships",
      "Slowest pages",
      "Two options to choose from",
      "Open questions",
    ]);
    const first = row("Late orders by week").closest("li") as HTMLElement;
    expect(first.textContent).toContain("Shipped and late orders a day as bars");
    expect(first.textContent).toContain("2d");
    expect(panel().textContent).toContain(".moonvane/surfaces/late-orders-by-week.kdl · used 2d ago");
    // Its surface, drawn with the data its file shows.
    expect(await within(panel()).findByText("Wednesday stands out: the van came two hours late.")).toBeTruthy();
    expect(within(panel()).getByRole("region", { name: "Late orders last week" })).toBeTruthy();
  });

  it("shows the template you go to, and says where one of your own is and that it was never used", async () => {
    await open(
      bridgeWith((kept) => ({
        ...kept,
        shelves: { ...kept.shelves, own: kept.shelves.own.map((t) => ({ ...t, used: null })) },
      })),
    );
    act(() => row("Open questions").focus());
    expect(panel().textContent).toContain("Yours · open-questions.kdl · never used");
    expect(await within(panel()).findByText("How long is a gift card valid?")).toBeTruthy();
  });

  it("finds by a name and by what a template is for, and says when nothing matches", async () => {
    await open();
    const find = screen.getByRole("searchbox", { name: "Search names and what they are for" });
    fireEvent.change(find, { target: { value: "slow" } });
    expect(titles()).toEqual(["Slowest pages"]);
    fireEvent.change(find, { target: { value: "doorstep" } });
    expect(titles()).toEqual(["How an order ships"]);
    fireEvent.change(find, { target: { value: "invoice" } });
    expect(screen.getByText("No template matches “invoice”.")).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Template" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Clear the search/ }));
    expect(titles()).toHaveLength(5);
  });

  it("goes to its search field with / and with the find key, and Esc empties it", async () => {
    await open();
    const find = screen.getByRole("searchbox");
    act(() => row("Late orders by week").focus());
    key("/");
    expect(document.activeElement).toBe(find);
    act(() => row("Late orders by week").focus());
    key("Mod+F");
    expect(document.activeElement).toBe(find);
    fireEvent.change(find, { target: { value: "slow" } });
    fireEvent.keyDown(find, { key: "Escape" });
    expect(titles()).toHaveLength(5);
  });

  it("has a tab for each shelf with how many it holds, which Tab steps through", async () => {
    await open();
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
      "All · 5",
      "shop-web · 3",
      "Yours · 2",
      "Macros · 2",
      "Tokens · 12",
      "List",
      "Pictures",
    ]);
    act(() => row("Late orders by week").focus());
    key("Tab");
    expect(shelf(/shop-web/).getAttribute("aria-checked")).toBe("true");
    expect(titles()).toEqual(["Late orders by week", "How an order ships", "Slowest pages"]);
    key("Tab");
    expect(titles()).toEqual(["Two options to choose from", "Open questions"]);
    expect(document.activeElement?.textContent).toBe("Two options to choose from");
    key("Shift+Tab");
    key("Shift+Tab");
    expect(shelf(/^All/).getAttribute("aria-checked")).toBe("true");
  });

  it("shows the templates as pictures with V, remembers it, and keeps the panel", async () => {
    await open();
    act(() => row("How an order ships").focus());
    key("V");
    expect(localStorage.getItem("moonvane.library.view")).toBe("pictures");
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(5);
    const card = row("How an order ships").closest(".kd-library-card") as HTMLElement;
    expect(card.getAttribute("data-picked")).toBe("true");
    expect(card.textContent).toContain("The steps from cart to doorstep.");
    expect(card.textContent).toContain("used 7d ago");
    // The picture is the app's own drawing of the file, and no part of it can be reached.
    await waitFor(() => expect(card.querySelector(".kd-library-picture .kd-surf")).toBeTruthy());
    expect(card.querySelector(".kd-library-picture")?.hasAttribute("inert")).toBe(true);
    expect(within(panel()).getByRole("heading", { name: "How an order ships" })).toBeTruthy();
    expect(document.activeElement).toBe(row("How an order ships"));
    cleanup();
    Reflect.deleteProperty(window, "moonvane");
    await open();
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(5);
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(0);
  });

  it("moves through the pictures with H and L, and with J and K", async () => {
    localStorage.setItem("moonvane.library.view", "pictures");
    await open();
    act(() => row("Late orders by week").focus());
    key("L");
    expect(document.activeElement).toBe(row("How an order ships"));
    expect(within(panel()).getByRole("heading", { name: "How an order ships" })).toBeTruthy();
    key("ArrowRight");
    key("H");
    expect(document.activeElement).toBe(row("How an order ships"));
    key("J");
    expect(document.activeElement).toBe(row("Slowest pages"));
    key("K");
    expect(document.activeElement).toBe(row("How an order ships"));
  });

  it("stays on its row at the top and the bottom of the pictures, where no card is above or below", async () => {
    localStorage.setItem("moonvane.library.view", "pictures");
    await open();
    // Three cards in a row, then two: a page in a test lays nothing out, so say where each card is.
    const cards = [...document.querySelectorAll<HTMLElement>(".kd-library-card-name")];
    cards.forEach((card, i) => {
      card.getBoundingClientRect = () => new DOMRect((i % 3) * 220, Math.floor(i / 3) * 240, 210, 20);
    });
    act(() => row("How an order ships").focus());
    key("K");
    expect(document.activeElement).toBe(row("How an order ships"));
    key("J");
    expect(document.activeElement).toBe(row("Open questions"));
    key("J");
    expect(document.activeElement).toBe(row("Open questions"));
    key("ArrowUp");
    expect(document.activeElement).toBe(row("How an order ships"));
  });

  it("goes from the list into the panel with L, and back to the picked template with H", async () => {
    await open();
    act(() => row("Slowest pages").focus());
    key("L");
    expect(document.activeElement).toBe(within(panel()).getByRole("button", { name: /^Use in a new session/ }));
    expect(within(panel()).getByRole("heading", { name: "Slowest pages" })).toBeTruthy();
    key("H");
    expect(document.activeElement).toBe(row("Slowest pages"));
    key("ArrowRight");
    key("ArrowLeft");
    expect(document.activeElement).toBe(row("Slowest pages"));
    expect(document.querySelector(".kd-library-foot")?.textContent).toContain("to the panel, back");
  });

  it("goes to New session with the picked template on ↵, from its button and from its menu", async () => {
    await open();
    const ships = { shelf: "project", folder: FOLDER, file: "how-an-order-ships.kdl", name: "How an order ships" };
    act(() => row("How an order ships").focus());
    key("Enter");
    expect(inNew.mock.calls).toEqual([[ships]]);
    const use = within(panel()).getByRole("button", { name: /^Use in a new session/ });
    expect(use.textContent).toBe("Use in a new session↵");
    fireEvent.click(use);
    const menu = await rightClick(row("Open questions"), /Open questions/);
    expect(menu.rows[0]).toBe("Use in a new session↵");
    menu.pick(/Use in a new session/);
    expect(inNew.mock.calls.map(([t]) => t.name)).toEqual([
      "How an order ships",
      "How an order ships",
      "Open questions",
    ]);
    expect(inNew.mock.lastCall).toEqual([{ shelf: "own", file: "open-questions.kdl", name: "Open questions" }]);
    // No session ran last, so there is none to use it in.
    expect(screen.queryByRole("button", { name: /^Use in “/ })).toBeNull();
    expect(document.querySelector(".kd-library-foot")?.textContent).toContain("use in a new session");
    expect(document.querySelector(".kd-library-foot")?.textContent).not.toContain("use in the last session");
  });

  it("asks the session shown last for the picked template's surface on Ctrl+↵, and counts that as a use", async () => {
    const sent = vi.fn(async (_message: string) => undefined);
    const templates = bridgeWith();
    const used = vi.spyOn(templates, "used");
    await open(templates, true, { name: "Refund emails", cwd: FOLDER, open: sent });
    act(() => row("How an order ships").focus());
    key("Mod+Enter");
    await waitFor(() =>
      expect(used).toHaveBeenCalledWith({ ...{ shelf: "project", folder: FOLDER }, file: "how-an-order-ships.kdl" }),
    );
    // That session works in the template's folder, so it reads the file itself.
    expect(sent.mock.calls[0]?.[0]).toMatch(
      /^Start a surface from my template “How an order ships”\.\nIts source is the file `\.moonvane\/surfaces\/how-an-order-ships\.kdl` in this folder: read it\./,
    );
    const use = within(panel()).getByRole("button", { name: /^Use in “Refund emails”/ });
    expect(use.textContent).toBe("Use in “Refund emails”Ctrl↵");
    act(() => row("Open questions").focus());
    fireEvent.click(within(panel()).getByRole("button", { name: /^Use in “Refund emails”/ }));
    // One of your own goes in the message, which every session can take.
    await waitFor(() => expect(sent.mock.calls[1]?.[0]).toContain("Its source is below."));
    expect(document.querySelector(".kd-library-foot")?.textContent).toContain("use in the last session");
    const menu = await rightClick(row("Slowest pages"), /Slowest pages/);
    expect(menu.rows.slice(0, 2)).toEqual(["Use in a new session↵", "Use in “Refund emails”Ctrl↵"]);
  });

  it("asks the last session once for a key pressed twice, and says apart that a sent one wasn't counted", async () => {
    const sent = vi.fn(async (_message: string) => undefined);
    const templates = bridgeWith();
    vi.spyOn(templates, "used").mockRejectedValue(new Error("The profile folder can't be written"));
    await open(templates, true, { name: "Refund emails", cwd: "/Users/me/Projects/shop-api", open: sent });
    notice.mockClear();
    act(() => row("How an order ships").focus());
    // Its source is read first, and the second press comes meanwhile.
    key("Mod+Enter");
    key("Mod+Enter");
    await waitFor(() =>
      expect(notice.mock.calls).toEqual([
        ["“How an order ships” was sent, but couldn't be marked as used: The profile folder can't be written"],
      ]),
    );
    expect(sent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Couldn't use/)).toBeNull();
    // Once it is sent, it can be used again.
    key("Mod+Enter");
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  });

  it("cuts a long session's name in the menu, and keeps it whole on the button", async () => {
    const name = "Refund emails for orders that came late before the holidays";
    await open(bridgeWith(), true, { name, cwd: FOLDER, open: vi.fn(async () => undefined) });
    act(() => row("How an order ships").focus());
    expect(within(panel()).getByRole("button", { name: /^Use in “/ }).textContent).toBe(`Use in “${name}”Ctrl↵`);
    const menu = await rightClick(row("How an order ships"), /How an order ships/);
    expect(menu.rows[1]).toBe("Use in “Refund emails for order…”Ctrl↵");
  });

  it("says why a template couldn't be used, and uses none whose file has a mistake", async () => {
    const refused = async () => Promise.reject(new Error("The session ended"));
    const broken = one("returns.kdl", "Returns by reason", {
      problem: { message: "Unknown primitive", line: 3, col: 3 },
    });
    await open(
      bridgeWith(
        withProject(
          { templates: [one("ships.kdl", "How an order ships"), broken] },
          { "ships.kdl": 'surface "s" title="Ships" { text "Hi" }' },
        ),
      ),
      true,
      { name: "Refund emails", cwd: "/Users/me/Projects/shop-api", open: refused },
    );
    act(() => row("How an order ships").focus());
    key("Mod+Enter");
    expect(await screen.findByText("Couldn't use “How an order ships”: The session ended")).toBeTruthy();
    act(() => row("Returns by reason").focus());
    const use = within(panel()).getByRole<HTMLButtonElement>("button", { name: /^Use in a new session/ });
    expect(use.disabled).toBe(true);
    expect(within(panel()).queryByRole("button", { name: /^Use in “/ })).toBeNull();
    inNew.mockClear();
    key("Enter");
    key("Mod+Enter");
    expect(inNew).not.toHaveBeenCalled();
  });

  it("renames the picked template with F2, in a sheet", async () => {
    await open();
    act(() => row("Slowest pages").focus());
    key("F2");
    const sheet = await screen.findByRole("dialog", { name: "Rename the template" });
    const name = within(sheet).getByRole("textbox", { name: "Name" });
    expect((name as HTMLInputElement).value).toBe("Slowest pages");
    fireEvent.change(name, { target: { value: "Pages that take long" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Rename/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(titles()).toContain("Pages that take long");
    expect(titles()).not.toContain("Slowest pages");
    expect(within(panel()).getByRole("heading", { name: "Pages that take long" })).toBeTruthy();
  });

  it("moves the picked template to the trash with its key, and says where it went", async () => {
    await open();
    act(() => row("How an order ships").focus());
    key("Mod+Backspace");
    expect((await screen.findByRole("status")).textContent).toBe(
      "Moved “How an order ships” to the trash. Put it back from there to have it again.",
    );
    expect(titles()).not.toContain("How an order ships");
    expect(screen.getByRole("heading", { name: "shop-web, 2" })).toBeTruthy();
    // The focus goes on to a template that is still there.
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Late orders by week"));
  });

  it("deletes one template when its key is held down or pressed twice, and keeps the view while V is held", async () => {
    const templates = await open();
    const remove = vi.spyOn(templates, "remove");
    act(() => row("How an order ships").focus());
    const held = { key: "Backspace", code: "Backspace", ctrlKey: true };
    act(() => {
      fireEvent.keyDown(row("How an order ships"), held);
      // Before the first is done.
      fireEvent.keyDown(row("How an order ships"), held);
    });
    await screen.findByRole("status");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Late orders by week"));
    act(() => {
      for (let n = 0; n < 3; n++) fireEvent.keyDown(document.activeElement ?? document.body, { ...held, repeat: true });
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(titles()).toHaveLength(4);
    key("V");
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "v", code: "KeyV", repeat: true });
    });
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(4);
  });

  it("copies a template and moves one to the other shelf, from the panel", async () => {
    await open();
    fireEvent.click(within(panel()).getByRole("button", { name: "Duplicate" }));
    await waitFor(() => expect(titles()).toContain("Late orders by week copy"));
    expect(within(panel()).getByRole("heading", { name: "Late orders by week copy" })).toBeTruthy();
    fireEvent.click(within(panel()).getByRole("button", { name: "Move to Yours" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Yours, in every project, 3" })).toBeTruthy());
    expect(panel().textContent).toContain("Yours · late-orders-by-week-copy.kdl");
    fireEvent.click(within(panel()).getByRole("button", { name: "Move to shop-web" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "shop-web, 4" })).toBeTruthy());
  });

  it("keeps the moved template picked when onChange fires before move resolves", async () => {
    const templates = bridgeWith();
    const move = templates.move.bind(templates);
    let finishMove: (() => void) | undefined;
    templates.move = (at, to) =>
      new Promise<string>((resolve, reject) => {
        // Trigger the mutation (and its synchronous onChange) before the invoke promise settles.
        const moved = move(at, to);
        finishMove = () => void moved.then(resolve, reject);
      });
    await open(templates);
    fireEvent.click(within(panel()).getByRole("button", { name: "Move to Yours" }));
    // Flush microtasks while move() has not settled yet: onChange must not render the new shelf with the old key.
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: "Yours, in every project, 3" })).toBeNull();
    await act(async () => finishMove?.());
    await waitFor(() => expect(screen.getByRole("heading", { name: "Yours, in every project, 3" })).toBeTruthy());
    expect(panel().textContent).toContain("Yours · late-orders-by-week.kdl");
  });

  it("says why a change couldn't be made, and leaves the template", async () => {
    const templates = bridgeWith();
    templates.remove = () => Promise.reject(new Error("The trash is full"));
    await open(templates);
    fireEvent.click(within(panel()).getByRole("button", { name: /Delete/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't delete the template: The trash is full");
    expect(titles()).toHaveLength(5);
  });

  it.each(["list", "pictures"])("has the same actions on a right-click, in the %s", async (mode) => {
    localStorage.setItem("moonvane.library.view", mode);
    await open();
    const menu = await rightClick(row("Open questions"), /Open questions/);
    expect(menu.rows).toEqual([
      ...["Use in a new session↵", "EditE", "RenameF2", "Duplicate", "Move to shop-web"],
      ...["Don't tell Claude of it", "DeleteCtrl⌫"],
    ]);
    menu.pick(/Move to shop-web/);
    await waitFor(() => expect(screen.getByRole("heading", { name: "shop-web, 4" })).toBeTruthy());
    const again = await rightClick(row("Open questions"), /Open questions/);
    expect(again.rows).toContain("Move to Yours");
    again.pick(/Delete/);
    await waitFor(() => expect(titles()).not.toContain("Open questions"));
  });

  it("offers every project to move one of your own to, when there is more than one", async () => {
    const more: ProjectShelf = {
      ...{ folder: "/Users/me/Projects/shop-api", trusted: true, templates: [], macros: [], tokens: [], problems: [] },
    };
    await open(
      bridgeWith((kept) => ({ ...kept, shelves: { ...kept.shelves, projects: [...kept.shelves.projects, more] } })),
    );
    // A project without a kit has no shelf to show, and can still get its first template.
    expect(screen.queryByRole("radio", { name: /shop-api/ })).toBeNull();
    fireEvent.contextMenu(row("Open questions"));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Move to/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "shop-api" }));
    expect(await screen.findByRole("radio", { name: "shop-api · 1" })).toBeTruthy();
  });

  it("has a switch for whether Claude is told of the template, and the way to the rules in Settings", async () => {
    const templates = await open();
    const told = within(panel()).getByRole("switch", { name: "Claude is told of it in new sessions" });
    expect(told.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(told);
    await waitFor(() => expect(within(panel()).getByRole("switch").getAttribute("aria-checked")).toBe("false"));
    expect((await templates.list()).projects[0]?.templates[0]?.told).toBe(false);
    fireEvent.click(within(panel()).getByRole("button", { name: /Rules in Settings/ }));
    expect(onSettings).toHaveBeenCalledOnce();
  });

  it("says what is wrong with a broken file and where, and draws nothing of it", async () => {
    const problem = { message: "Unknown primitive `chrat`", line: 3, col: 5 };
    await open(bridgeWith(withProject({ templates: [one("broken.kdl", "broken.kdl", { problem })] })));
    expect(row("broken.kdl").closest("li")?.textContent).toContain("Line 3, column 5: Unknown primitive `chrat`");
    expect(within(panel()).getByRole("alert").textContent).toBe(
      "This file has a mistake, so no surface can start from it. Line 3, column 5: Unknown primitive `chrat`",
    );
    expect(panel().querySelector(".kd-surf")).toBeNull();
    key("V");
    expect(row("broken.kdl").closest(".kd-library-card")?.textContent).toContain("Has a mistake");
  });

  it("says that a project's kit isn't trusted for good, and shows nothing of it", async () => {
    await open(bridgeWith(withProject({ trusted: false, templates: [] })));
    expect(screen.getByRole("radio", { name: "shop-web · 0" })).toBeTruthy();
    const group = screen.getByRole("region", { name: "shop-web, 0" });
    expect(group.textContent).toContain(
      "MoonVane reads nothing of this kit until you trust the project settings of ~/Projects/shop-web for good",
    );
    expect(titles()).toEqual(["Two options to choose from", "Open questions"]);
  });

  it("says what is wrong with a shelf that can't be read", async () => {
    await open(
      bridgeWith((kept) => ({
        ...kept,
        shelves: { ...kept.shelves, own: [], ownProblem: "Your own templates: EACCES: permission denied" },
      })),
    );
    expect(screen.getByRole("alert").textContent).toBe("Your own templates: EACCES: permission denied");
  });

  it("says that it reads, then that there are none yet", async () => {
    await open(bridgeWith(() => ({ shelves: { own: [], ownProblem: null, projects: [] }, sources: {} })));
    expect(screen.getByText(/^No templates yet\. New template makes one with Claude/)).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Template" })).toBeNull();
  });

  it("says why the templates couldn't be read", async () => {
    const templates = bridgeWith();
    templates.list = () => Promise.reject(new Error("The profile is locked"));
    renderInApp(<Library templates={templates} />);
    expect(screen.getByText("Reading your templates…")).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the templates: The profile is locked");
    expect(screen.queryByText("Reading your templates…")).toBeNull();
  });

  it("reads the shelves again when their files change outside the app", async () => {
    const templates = await open();
    await act(() => templates.describe({ shelf: "own", file: "open-questions.kdl" }, "What is still open."));
    expect(row("Open questions").closest("li")?.textContent).toContain("What is still open.");
  });

  it("answers to its keys' new keys alone when they are changed", async () => {
    bindKeys({
      "library.view": "%",
      "library.find": "Mod+Shift+U",
      "library.rename": "F6",
      "library.delete": "F7",
      "library.edit": "F9",
    });
    await open();
    const first = () => act(() => row("Late orders by week").focus());
    first();
    for (const old of ["V", "/", "E", "F2", "Mod+Backspace"]) key(old);
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(0);
    expect(document.activeElement).toBe(row("Late orders by week"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(titles()).toHaveLength(5);
    // The chips show the new keys too.
    expect(document.querySelector(".kd-library-mode")?.textContent).toBe("ListPictures%");
    key("Mod+Shift+U");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    first();
    key("F6");
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Rename the template" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    first();
    key("F9");
    expect(await screen.findByRole("textbox", { name: "Source of Late orders by week" })).toBeTruthy();
    key("Escape");
    await waitFor(() => expect(document.activeElement).toBe(row("Late orders by week")));
    key("F7");
    await waitFor(() => expect(titles()).not.toContain("Late orders by week"));
    key("%");
    expect(document.querySelectorAll(".kd-library-card")).toHaveLength(4);
  });

  it("lists the kit's macros with what each takes, and shows what the picked one draws", async () => {
    await open();
    fireEvent.click(shelf(/^Macros/));
    expect(titles()).toEqual(["stat", "order-row"]);
    expect(screen.getByRole("heading", { name: "shop-web, 2" })).toBeTruthy();
    expect(row("stat").closest("li")?.textContent).toContain("label, value");
    // They are a list alone, and nothing here changes them.
    expect(screen.queryByRole("radio", { name: "Pictures" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Template" })).toBeNull();
    const macro = screen.getByRole("complementary", { name: "Macro" });
    expect(within(macro).getByRole("heading", { level: 2 }).textContent).toBe("stat");
    expect(macro.textContent).toContain(".moonvane/surfaces/macros.kdl · ~/Projects/shop-web");
    expect(macro.textContent).toContain("label=value=");
    // Drawn by the app's own renderer, each param with its own name where its value goes.
    await waitFor(() => expect(macro.querySelector(".kd-surf")?.textContent).toContain("labelvalue"));
    act(() => row("stat").focus());
    key("V");
    key("F2");
    key("Mod+Backspace");
    expect(titles()).toEqual(["stat", "order-row"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem("moonvane.library.view")).toBeNull();
    // A name can't stand for an order to read inside, and the panel says what the DSL says of it.
    fireEvent.click(row("order-row"));
    const undrawn = screen.getByRole("complementary", { name: "Macro" });
    expect(undrawn.textContent).toMatch(
      /It can't be drawn with its params' names as their values, only in a surface that gives it real ones: .*binding/,
    );
    expect(undrawn.querySelector(".kd-surf")).toBeNull();
  });

  it("keeps the template you picked while you look at a macro or a token", async () => {
    await open();
    act(() => row("Slowest pages").focus());
    fireEvent.click(shelf(/^Macros/));
    fireEvent.click(row("order-row"));
    fireEvent.click(shelf(/^Tokens/));
    act(() => row("--ink").focus());
    fireEvent.click(shelf(/^All/));
    expect(within(panel()).getByRole("heading", { name: "Slowest pages" })).toBeTruthy();
  });

  it("says that no token matches in a kit without templates, where none are kept at all", async () => {
    await open(
      bridgeWith((kept) => {
        const { shelves, sources } = withProject({ templates: [] })(kept);
        return { shelves: { ...shelves, own: [] }, sources };
      }),
    );
    fireEvent.click(shelf(/^Tokens/));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No token matches “zzz”.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Clear the search/ })).toBeTruthy();
  });

  it("draws a template that uses one of its kit's macros with it, in the panel and in its picture", async () => {
    const uses = '# template: Orders today\nsurface "today" title="Today" {\n  stat label="Orders" value="128"\n}';
    await open(bridgeWith(withProject({ templates: [one("today.kdl", "Orders today")] }, { "today.kdl": uses })));
    await waitFor(() => expect(panel().querySelector(".kd-surf")?.textContent).toContain("Orders128"));
    expect(panel().textContent).not.toContain("Unknown primitive");
    key("V");
    await waitFor(() =>
      expect(document.querySelector(".kd-library-picture .kd-surf")?.textContent).toContain("Orders128"),
    );
  });

  it("lists the kit's tokens with their values, found by either", async () => {
    await open();
    fireEvent.click(shelf(/^Tokens/));
    expect(titles()).toHaveLength(12);
    expect(row("--brand").closest("li")?.textContent).toContain("#0a7c66");
    expect(screen.queryByRole("complementary")).toBeNull();
    const find = screen.getByRole("searchbox");
    fireEvent.change(find, { target: { value: "corner" } });
    expect(titles()).toEqual(["--corner", "--corner-card"]);
    fireEvent.change(find, { target: { value: "system-ui" } });
    expect(titles()).toEqual(["--font"]);
    fireEvent.change(find, { target: { value: "invoice" } });
    expect(screen.getByText("No token matches “invoice”.")).toBeTruthy();
  });

  it("says what is wrong with a kit's macros or tokens under their own tab", async () => {
    const wrong = [
      ".moonvane/surfaces/macros.kdl: 3:1 Macro 'stat' is defined twice",
      ".moonvane/surfaces/tokens.kdl: 2:9 The value of --brand needs quotes",
    ];
    await open(bridgeWith(withProject({ macros: [], tokens: [], problems: wrong })));
    expect(shelf(/^Macros/).closest("label")?.textContent).toBe("Macros · 0");
    fireEvent.click(shelf(/^Macros/));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([wrong[0]]);
    fireEvent.click(shelf(/^Tokens/));
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([wrong[1]]);
  });

  it("has no Macros or Tokens tab while no kit has any", async () => {
    await open(bridgeWith(withProject({ macros: [], tokens: [] })));
    expect(screen.queryByRole("radio", { name: /^(Macros|Tokens)/ })).toBeNull();
  });

  it("opens at the template another view asked for", async () => {
    renderInApp(
      <Library
        templates={bridgeWith()}
        from={{ shelf: "all", query: "", picked: `project ${FOLDER}/slowest-pages.kdl`, making: null }}
      />,
    );
    expect(await within(await screen.findByRole("complementary")).findByRole("heading", { level: 2 })).toHaveProperty(
      "textContent",
      "Slowest pages",
    );
  });

  it.each([true, false])(
    "never runs a drawing with code, in the panel or a picture, with the setting %s",
    async (on) => {
      const code = `# template: Stock, live\nsurface "stock" title="Stock" slot=stage {\nsandbox label="The storeroom" """\n<script>parent.postMessage({ ran: true }, "*")</script>\n"""\n}`;
      const templates = bridgeWith(
        withProject({ templates: [one("stock.kdl", "Stock, live")] }, { "stock.kdl": code }),
      );
      await open(templates, on);
      const figure = await within(panel()).findByRole("figure", { name: "The storeroom" });
      // The setting is read first.
      await waitFor(() =>
        expect(figure.textContent).toContain(
          on ? "A drawing with code doesn't run while you look through templates." : "Drawings with code are off.",
        ),
      );
      key("V");
      await waitFor(() => expect(document.querySelector(".kd-library-picture .kd-surf")).toBeTruthy());
      expect(document.querySelector("iframe")).toBeNull();
    },
  );

  it("never runs a drawing with code that a kit's macro holds, in a template that uses it or under Macros", async () => {
    const live =
      'define "live" params=["label"] { sandbox label=$param.label """\n<script>parent.postMessage({ ran: true }, "*")</script>\n""" }';
    const uses = '# template: Stock, live\nsurface "stock" title="Stock" slot=stage {\n  live label="The storeroom"\n}';
    const kit = { macros: [{ name: "live", params: ["label"] }], macrosSource: live };
    await open(
      bridgeWith(withProject({ ...kit, templates: [one("stock.kdl", "Stock, live")] }, { "stock.kdl": uses })),
    );
    const figure = await within(panel()).findByRole("figure", { name: "The storeroom" });
    await waitFor(() =>
      expect(figure.textContent).toContain("A drawing with code doesn't run while you look through templates."),
    );
    fireEvent.click(shelf(/^Macros/));
    const macro = screen.getByRole("complementary", { name: "Macro" });
    await waitFor(() => expect(within(macro).getByRole("figure", { name: "label" })).toBeTruthy());
    expect(document.querySelector("iframe")).toBeNull();
  });
});
