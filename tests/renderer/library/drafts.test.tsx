// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { FOLDER } from "../../../src/renderer/example/demo-data.js";
import { LATE_DRAFT, LATE_ID, shopDrafts } from "../../../src/renderer/example/drafts-data.js";
import { libraryShelves } from "../../../src/renderer/example/library-data.js";
import { LibraryView } from "../../../src/renderer/library/LibraryView.js";
import { LIBRARY_START, type LibraryAt } from "../../../src/renderer/library/place.js";
import { type SessionSnapshot, SessionViews } from "../../../src/renderer/session/session-views.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { pressKey } from "../../helpers/press-key.js";
import { rightClick } from "../../helpers/right-click.js";
import { running } from "../../helpers/running-session.js";
import { renderInApp, withCodeDrawings } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";

// As the window does for every view.
beforeAll(keepFocus);
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "moonvane");
});

const NOW = Date.UTC(2026, 11, 31, 12);
const nothing: BridgeData = { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
type Drafts = NonNullable<BridgeData["templateDrafts"]>;

const onSession = vi.fn();
const notice = vi.fn();
const pickFolder = vi.fn(async (): Promise<string | null> => "/Users/me/Projects/shop-api");
beforeEach(() => void [onSession, notice, pickFolder].map((fn) => fn.mockClear()));

/** The Library, kept where you go in it as the window does, and a way to another view. */
function Library({ from, views }: { from: LibraryAt; views: SessionViews }) {
  const [at, setAt] = useState(from);
  const [shown, setShown] = useState(true);
  const { templates, templateDrafts: drafts } = window.moonvane;
  return (
    <>
      <button type="button" onClick={() => setShown(!shown)}>
        Elsewhere
      </button>
      {shown && (
        <LibraryView
          {...{ at, templates, mac: false, now: NOW }}
          onAt={setAt}
          onSettings={vi.fn()}
          use={{ inNew: vi.fn(), last: undefined, notice }}
          maker={{ drafts, views, folder: FOLDER, pickFolder, onSession, keyOf: () => undefined, notice }}
        />
      )}
    </>
  );
}

/** The Library on the example's drafts, or on `drafts`. */
async function open(given: { drafts?: Drafts; at?: Partial<LibraryAt>; views?: SessionViews } = {}) {
  const { drafts = shopDrafts(NOW), at, views = new SessionViews() } = given;
  installBridge({ ...nothing, templates: libraryShelves(NOW), templateDrafts: drafts });
  const { templates, templateDrafts } = window.moonvane;
  renderInApp(<Library from={{ ...LIBRARY_START, shelf: "drafts", ...at }} views={views} />, {
    settings: withCodeDrawings(true),
    templates,
  });
  await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
  return templateDrafts;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const radio = (name: string | RegExp) => screen.getByRole("radio", { name });
const key = (name: string) => act(() => pressKey(name, document.activeElement ?? document.body, { mac: false }));
const titles = () => [...document.querySelectorAll(".kd-list-title, .kd-library-card-name")].map((t) => t.textContent);
const panel = () => screen.getByRole("complementary", { name: "Draft" });
const picture = () => screen.getByRole("complementary", { name: "Picture" });
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

describe("the Drafts shelf", () => {
  it("lists your drafts after All, with how far each has come, and counts them as no templates", async () => {
    await open();
    expect(
      screen
        .getAllByRole("radio")
        .slice(0, 3)
        .map((r) => r.closest("label")?.textContent),
    ).toEqual(["All · 5", "Drafts · 2", "shop-web · 3"]);
    expect(screen.getByRole("heading", { name: "Drafts, 2" })).toBeTruthy();
    expect(titles()).toEqual(["Late orders by week", "Refund reasons"]);
    const [late, refunds] = [...document.querySelectorAll("li")].map((li) => li.textContent);
    expect(late).toContain("Drawn · no shelf yet2 min");
    expect(refunds).toContain("Described, nothing drawn yet3d");
    expect(panel().textContent).toContain("A draft · changed 2 min ago · no shelf yet");
    expect(await within(panel()).findByText("Wednesday stands out: the van came two hours late.")).toBeTruthy();
    expect(within(panel()).getByRole("heading", { name: "How it looks so far, with “Last week”" })).toBeTruthy();
  });

  it("has no tab without a draft, and shows every template then", async () => {
    await open({ drafts: [] });
    expect(screen.queryByRole("radio", { name: /^Drafts/ })).toBeNull();
    expect(titles()).toHaveLength(5);
  });

  it("has no row for a draft you began in a session and said nothing in yet", async () => {
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    const began = {
      ...late,
      id: "2a1d3e4f-5b6c-4d7e-8f90-1a2b3c4d5e6f",
      asked: "",
      title: null,
      dsl: "",
      drawn: false,
    };
    await open({ drafts: [began, late] });
    expect(titles()).toEqual(["Late orders by week"]);
    expect(screen.getByRole("heading", { name: "Drafts, 1" })).toBeTruthy();
  });

  it("says that nothing is drawn, with what you asked for, and can't name and save that", async () => {
    await open();
    act(() => button("Refund reasons").focus());
    expect(within(panel()).getByText("Nothing is drawn yet")).toBeTruthy();
    expect(panel().textContent).toContain("Why orders come back, the most common first.");
    expect(within(panel()).getByRole("button", { name: /^Name and save/ })).toHaveProperty("disabled", true);
    key("Mod+S");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows them as pictures too, where one without a drawing says so", async () => {
    await open();
    await settle();
    act(() => button("Late orders by week").focus());
    key("V");
    expect(radio("Pictures").getAttribute("aria-checked")).toBe("true");
    const cards = [...document.querySelectorAll(".kd-library-card")];
    await waitFor(() => expect(cards[0]?.querySelector(".kd-surf")).toBeTruthy());
    expect(cards[1]?.querySelector(".kd-library-picture")?.textContent).toBe("Nothing drawn yet");
    expect(cards[1]?.textContent).toContain("changed 3d ago");
  });

  it("finds a draft by its title and by what you asked for", async () => {
    await open();
    const find = screen.getByRole("searchbox");
    fireEvent.change(find, { target: { value: "common" } });
    expect(titles()).toEqual(["Refund reasons"]);
    fireEvent.change(find, { target: { value: "invoice" } });
    expect(screen.getByText("No draft matches “invoice”.")).toBeTruthy();
  });

  it("opens as a view with ↵ and as a session with ⌘↵, in the folder you were last in when it has none", async () => {
    const drafts = await open();
    const talk = vi.spyOn(drafts, "talk");
    act(() => button("Refund reasons").focus());
    key("Mod+Enter");
    await waitFor(() => expect(onSession).toHaveBeenCalledTimes(1));
    expect(talk).toHaveBeenCalledWith(shopDrafts(NOW)[1]?.id, FOLDER);
    act(() => button("Late orders by week").focus());
    key("Enter");
    expect(screen.getByRole("region", { name: "Make a template" })).toBeTruthy();
    expect(within(picture()).getByRole("heading", { name: "Late orders by week", level: 2 })).toBeTruthy();
  });

  it("doesn't pull focus back to the draft row after opening it as a session", async () => {
    await open();
    act(() => button("Refund reasons").focus());
    onSession.mockImplementationOnce(() => button("Elsewhere").focus());
    key("Mod+Enter");
    await waitFor(() => expect(onSession).toHaveBeenCalledTimes(1));
    await settle();
    expect(document.activeElement).toBe(button("Elsewhere"));
  });

  it("says why a draft's session doesn't open", async () => {
    const drafts = await open();
    vi.spyOn(drafts, "talk").mockRejectedValue(new Error("There is no folder /Users/me/Projects/shop-web any more"));
    fireEvent.click(button(/^Open as a session/));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't open the draft as a session: There is no folder /Users/me/Projects/shop-web any more",
    );
  });

  it("names and saves a draft with its example data, which then is a draft no more", async () => {
    const drafts = await open();
    const save = vi.spyOn(drafts, "save");
    await within(panel()).findByText("Wednesday stands out: the van came two hours late.");
    act(() => button("Late orders by week").focus());
    key("Mod+S");
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("textbox", { name: "Name" })).toHaveProperty("value", "Late orders by week");
    // It keeps its example data for the Library's picture, so there is nothing to leave out.
    expect(within(sheet).queryByRole("switch")).toBeNull();
    fireEvent.click(within(sheet).getByRole("radio", { name: "Yours, in every project" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(titles()).toEqual(["Refund reasons"]));
    expect(save).toHaveBeenCalledWith(LATE_ID, FOLDER, { name: "Late orders by week", when: null, shelf: "own" });
    expect(screen.getByRole("status").textContent).toBe("Saved as late-orders-by-week.kdl, with your own templates.");
  });

  it("names and saves with its key's new key alone when it is changed, on the shelf and in the view", async () => {
    bindKeys({ "library.save": "F8" });
    await open();
    const sheet = () => screen.queryByRole("dialog", { name: "Save as template" });
    act(() => button("Late orders by week").focus());
    key("Mod+S");
    expect(sheet()).toBeNull();
    expect(within(panel()).getByRole("button", { name: /^Name and save/ }).textContent).toBe("Name and saveF8");
    key("F8");
    await waitFor(() => expect(sheet()).not.toBeNull());
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(sheet()).toBeNull());
    fireEvent.click(button(/^Open as a view/));
    await waitFor(() => expect(button(/^Name and save/)).toHaveProperty("disabled", false));
    key("Mod+S");
    expect(sheet()).toBeNull();
    key("F8");
    await waitFor(() => expect(sheet()).not.toBeNull());
  });

  it("deletes a draft to the trash from its menu, and says how to have it back", async () => {
    const drafts = await open();
    const remove = vi.spyOn(drafts, "remove");
    const menu = await rightClick(button("Refund reasons"), /Refund reasons/);
    expect(menu.rows).toEqual(["Open as a view↵", "Open as a sessionCtrl↵", "Name and saveCtrlS", "DeleteCtrl⌫"]);
    menu.pick(/^Delete/);
    await waitFor(() => expect(titles()).toEqual(["Late orders by week"]));
    expect(remove).toHaveBeenCalledWith(shopDrafts(NOW)[1]?.id);
    expect(screen.getByRole("status").textContent).toBe(
      "Moved “Refund reasons” to the trash. Put it back from there to have it again.",
    );
  });

  it("says what is wrong with a draft that has a mistake, or can't be read", async () => {
    const [late, refunds] = shopDrafts(NOW);
    if (!late || !refunds) throw new Error("The example has no drafts");
    await open({ drafts: [{ ...late, problem: { message: "Unknown primitive 'txt'", line: 4, col: 3 } }, refunds] });
    expect(within(panel()).getByRole("alert").textContent).toContain("Line 4, column 3: Unknown primitive 'txt'");
    expect(within(panel()).getByRole("button", { name: /^Name and save/ })).toHaveProperty("disabled", true);
  });

  it("lists one whose file can't be read, so that you can delete it", async () => {
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    const problem = { message: "Its file holds no draft", line: null, col: null };
    await open({ drafts: [{ ...late, asked: "", title: null, dsl: "", drawn: false, problem }] });
    expect(titles()).toEqual(["A draft"]);
    expect(within(panel()).getByRole("alert").textContent).toContain("Its file holds no draft");
    expect(within(panel()).getByRole("button", { name: /^Delete/ })).toHaveProperty("disabled", false);
  });

  it.each(["list", "pictures", "view"])("never runs a drawing with code from the shelf's %s", async (from) => {
    const code =
      'surface "stock" title="Stock" { sandbox "<script>parent.postMessage({ ran: true })</script>" label="Stock" }';
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ drafts: [{ ...late, title: "Stock", dsl: code, others: [] }] });
    await settle();
    act(() => button("Stock").focus());
    if (from !== "list") key(from === "view" ? "Enter" : "V");
    await waitFor(() => expect(document.querySelector(".kd-surf")).toBeTruthy());
    expect(document.querySelector("iframe, webview")).toBeNull();
  });
});

describe("a new template", () => {
  const words = () => screen.getByRole("textbox", { name: "Say what the template should show" });

  it("becomes a draft with a talk in the folder you were last in once you ask", async () => {
    const drafts = await open({ drafts: [], at: { shelf: "all" } });
    const talk = vi.spyOn(drafts, "talk");
    fireEvent.click(button("New template"));
    expect(document.activeElement).toBe(words());
    expect(screen.getByText(/^Claude works in ~\/Projects\/shop-web, the folder you were last in/)).toBeTruthy();
    expect(button(/^Ask/)).toHaveProperty("disabled", true);
    fireEvent.change(words(), { target: { value: "Refunds a month" } });
    key("Mod+Enter");
    await screen.findByText("Steps");
    const [made] = await drafts.list();
    expect(made).toMatchObject({ asked: "Refunds a month", folder: FOLDER });
    expect(talk).toHaveBeenCalledWith(made?.id, FOLDER);
    expect(within(picture()).getByText("Nothing is drawn yet")).toBeTruthy();
    // One draft, also once the view goes.
    fireEvent.click(button("Elsewhere"));
    await settle();
    expect(await drafts.list()).toHaveLength(1);
  });

  it("works in another folder you pick", async () => {
    const drafts = await open({ drafts: [], at: { making: { draft: null } } });
    const talk = vi.spyOn(drafts, "talk");
    fireEvent.click(button("Another folder"));
    expect(await screen.findByText(/^Claude works in ~\/Projects\/shop-api and can use/)).toBeTruthy();
    fireEvent.change(words(), { target: { value: "Refunds a month" } });
    fireEvent.click(button(/^Ask/));
    await waitFor(() => expect(talk).toHaveBeenCalledWith(expect.any(String), "/Users/me/Projects/shop-api"));
  });

  it("is kept when you leave without asking, with no question, and leaves nothing behind without words", async () => {
    const drafts = await open({ drafts: [], at: { making: { draft: null } } });
    key("Escape");
    expect(titles()).toHaveLength(5);
    expect(await drafts.list()).toEqual([]);
    fireEvent.click(button("New template"));
    fireEvent.change(words(), { target: { value: "Refunds a month" } });
    fireEvent.click(button("Elsewhere"));
    await settle();
    expect(await drafts.list()).toMatchObject([{ asked: "Refunds a month", folder: null, drawn: false }]);
  });

  it("leaves you where you went while its talk began", async () => {
    const drafts = await open({ drafts: [], at: { making: { draft: null } } });
    let begins: (id: string) => void = () => undefined;
    vi.spyOn(drafts, "talk").mockReturnValue(new Promise((yes) => void (begins = yes)));
    fireEvent.change(words(), { target: { value: "Refunds a month" } });
    fireEvent.click(button(/^Ask/));
    await settle();
    key("Escape");
    await act(async () => begins("9"));
    await settle();
    expect(screen.queryByRole("region", { name: "Make a template" })).toBeNull();
    expect(await drafts.list()).toHaveLength(1);
  });

  it("says on the draft why its talk didn't begin", async () => {
    const drafts = await open({ drafts: [], at: { making: { draft: null } } });
    vi.spyOn(drafts, "talk").mockRejectedValue(new Error("Claude Code isn't installed"));
    fireEvent.change(words(), { target: { value: "Refunds a month" } });
    fireEvent.click(button(/^Ask/));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't begin the talk with Claude: Claude Code isn't installed",
    );
    expect(await drafts.list()).toHaveLength(1);
  });
});

describe("the view for making a template", () => {
  const MAKING = { making: { draft: LATE_ID } };
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
  const source = () => screen.getByRole("textbox", { name: "Source of Late orders by week" });
  const lines = () => [...source().querySelectorAll(".kd-make-line")].map((l) => l.textContent);
  const drawnText = () => within(picture()).queryAllByText(/stands out|No orders this week/)[0]?.textContent;
  /** Puts `text` in the source in place of what is there, as you would with ⌘A and ⌘V. */
  const writes = (text: string) => {
    fireEvent.keyDown(source(), { key: "a", ctrlKey: true });
    fireEvent.paste(source(), { clipboardData: { getData: (type: string) => (type === "text/plain" ? text : "") } });
  };
  async function bench(views?: SessionViews) {
    const drafts = await open({ at: MAKING, ...(views && { views }) });
    await waitFor(() => expect(drawnText()).toBe("Wednesday stands out: the van came two hours late."));
    return drafts;
  }

  it("tries the draft with other data, which changes the picture and not the draft", async () => {
    const drafts = await bench();
    const write = vi.spyOn(drafts, "write");
    fireEvent.click(radio("Week 51"));
    expect(drawnText()).toBe("Friday stands out: 14 of 70 were late.");
    fireEvent.click(radio("No orders"));
    expect(drawnText()).toBe("No orders this week.");
    fireEvent.click(radio("Last week"));
    expect(drawnText()).toBe("Wednesday stands out: the van came two hours late.");
    expect(write).not.toHaveBeenCalled();
    expect((await drafts.read(LATE_ID)).dsl).toBe(LATE_DRAFT);
  });

  it("says what is settled, a line for each step, and Change begins the message to Claude", async () => {
    await bench();
    const says = [...document.querySelectorAll(".kd-make-lines > li")].map((li) => li.textContent);
    expect(says).toEqual([
      "What it is forA template for a week's late orders. Bars a day, and say which day stands out.Change",
      "Starts fromNothing: a new surface.Change",
      "What it showsBars, “Orders a day”; and a line of text.Change",
      "What it asks forweek, a list, each with day, shipped and late; note, textChange",
      "Name and shelfNot yet.Change",
    ]);
    fireEvent.click(button("Change what it shows"));
    expect(box().value).toBe("Change what it shows: ");
    expect(document.activeElement).toBe(box());
    // What you were writing stays.
    fireEvent.change(box(), { target: { value: "Make it blue." } });
    fireEvent.click(button("Change what it shows"));
    expect(box().value).toBe("Make it blue.\nChange what it shows: ");
    fireEvent.click(radio("What it asks for"));
    expect(screen.getByText("note").closest("li")?.textContent).toBe("notetext");
  });

  it("keeps what you change in the source in the draft as you go, and the picture follows", async () => {
    const drafts = await bench();
    fireEvent.click(radio("Source"));
    expect(lines()).toEqual(LATE_DRAFT.split("\n"));
    writes(LATE_DRAFT.replace("text $data.note", 'text "The van is on time."'));
    expect(await within(picture()).findByText("The van is on time.")).toBeTruthy();
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toContain("The van is on time."));
  });

  it("keeps the last words you typed when you leave at once", async () => {
    const drafts = await bench();
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace("text $data.note", 'text "The van is on time."'));
    key("Escape");
    await settle();
    expect((await drafts.read(LATE_ID)).dsl).toContain("The van is on time.");
    expect(titles()[0]).toBe("Late orders by week");
  });

  it("says a mistake under its line, keeps the last picture, and waits with Name and save", async () => {
    const drafts = await bench();
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace("text $data.note", "txt $data.note"));
    expect(source().querySelector("[data-mistake] + .kd-make-mistake")?.textContent).toBe(
      "Column 3: Unknown primitive 'txt'",
    );
    expect(source().querySelector("[data-mistake]")?.textContent).toBe("  txt $data.note");
    expect(drawnText()).toBe("Wednesday stands out: the van came two hours late.");
    expect(within(picture()).getByText("How it looked before the mistake on line 4")).toBeTruthy();
    expect(screen.getByText("Name and save waits until line 4 is right.")).toBeTruthy();
    expect(button(/^Name and save/)).toHaveProperty("disabled", true);
    expect(button("Fix line 4")).toBeTruthy();
    // The draft has it all the same.
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toContain("txt $data.note"));
  });

  it("shows what Claude draws, and gives you back a source with a mistake that it drew over", async () => {
    const drafts = await bench();
    fireEvent.click(radio("Source"));
    const wrong = LATE_DRAFT.replace("text $data.note", "txt $data.note");
    writes(wrong);
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toBe(wrong));
    await settle();
    const { draws } = window as unknown as { draws: (id: string, dsl: string) => void };
    act(() => draws(LATE_ID, 'surface "late" title="Late orders by week" { text "Claude was here." }'));
    expect(await within(picture()).findByText("Claude was here.")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Put mine back" }));
    expect(lines()).toEqual(wrong.split("\n"));
    expect(screen.queryByRole("button", { name: "Put mine back" })).toBeNull();
  });

  it("says when the draft can't be written", async () => {
    const drafts = await bench();
    vi.spyOn(drafts, "write").mockRejectedValue(new Error("No space left on the disk"));
    fireEvent.click(radio("Source"));
    writes(`${LATE_DRAFT}\n`);
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't keep the draft: No space left on the disk");
  });

  it("says when what Claude drew can't be kept, until a drawing is", async () => {
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ at: MAKING, drafts: [{ ...late, unkept: "No space left on the disk" }] });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't keep what Claude drew in the draft: No space left on the disk",
    );
    const { draws } = window as unknown as { draws: (id: string, dsl: string) => void };
    act(() => draws(LATE_ID, 'surface "late" title="Late orders by week" { text "Claude was here." }'));
    expect(await within(picture()).findByText("Claude was here.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes back to the Drafts shelf from its tab, with the draft as you left it", async () => {
    const drafts = await open({ at: { making: { draft: shopDrafts(NOW)[1]?.id ?? "" }, picked: LATE_ID } });
    fireEvent.click(radio("Source"));
    const words = 'surface "refunds" title="Refunds" { text "Most came back too small." }';
    const field = await screen.findByRole("textbox", { name: "Source of Refund reasons" });
    fireEvent.paste(field, { clipboardData: { getData: (type: string) => (type === "text/plain" ? words : "") } });
    expect(radio(/^Drafts/).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(radio(/^Drafts/));
    expect(screen.queryByRole("region", { name: "Make a template" })).toBeNull();
    await waitFor(() => expect(titles()).toEqual(["Refunds", "Late orders by week"]));
    // The one you were at is the one it shows whole.
    expect(within(panel()).getByRole("heading", { name: "Refunds" })).toBeTruthy();
    expect((await drafts.list())[0]).toMatchObject({ title: "Refunds" });
  });

  it("goes back to all templates from that tab while there is no draft yet", async () => {
    await open({ drafts: [], at: { making: { draft: null } } });
    fireEvent.click(radio(/^All/));
    expect(titles()).toHaveLength(5);
  });

  it("says that example data can't be read, and waits with Name and save", async () => {
    await bench();
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace(/^# \$data:.*$/m, "# $data: {week: }"));
    expect(source().querySelector(".kd-make-mistake")?.textContent).toContain("The example data can't be read: ");
    expect(button(/^Name and save/)).toHaveProperty("disabled", true);
  });

  it("is still empty when you come back after you took everything out of the source", async () => {
    const drafts = await bench();
    fireEvent.click(radio("Source"));
    fireEvent.keyDown(source(), { key: "a", ctrlKey: true });
    fireEvent.keyDown(source(), { key: "Backspace" });
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toBe(""));
    await settle();
    key("Escape");
    fireEvent.click(button(/^Open as a view/));
    fireEvent.click(radio("Source"));
    expect(document.querySelector(".kd-make-line")?.textContent).toBe("");
  });

  it("saves a draft as a new template also after another with the same surface was saved", async () => {
    const [late, refunds] = shopDrafts(NOW);
    if (!late || !refunds) throw new Error("The example has no drafts");
    await open({ drafts: [late, { ...late, id: refunds.id }] });
    const name = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    await waitFor(() => expect(button(/^Name and save/)).toHaveProperty("disabled", false));
    fireEvent.click(button(/^Name and save/));
    fireEvent.change(name(), { target: { value: "Late orders in shop-web" } });
    fireEvent.click(button(/^Save/));
    await waitFor(() => expect(titles()).toHaveLength(1));
    await waitFor(() => expect(button(/^Name and save/)).toHaveProperty("disabled", false));
    fireEvent.click(button(/^Name and save/));
    expect(name().value).toBe("Late orders by week");
  });

  it("goes back to the shelves once the draft is gone", async () => {
    const drafts = await bench();
    await act(() => drafts.remove(LATE_ID));
    expect(titles()).toEqual(["Refund reasons"]);
  });

  /** The window's sessions with one that makes the draft, which is a real one on a fake agent. */
  function withTalk() {
    const session = running();
    const info = { id: "9", cwd: FOLDER, makes: LATE_ID, title: "New template", state: "running", startedAt: 0 };
    const snap = { info, ring: "idle", status: "Idle" } as unknown as SessionSnapshot;
    const snaps = [snap];
    const sendWhenRunning = vi.fn(async (_id: string, text: string) => session.claude.sendChat(text));
    const views = {
      ...{ subscribe: () => () => undefined, getSnapshot: () => snaps },
      ...{ client: () => session.claude, sendWhenRunning },
    } as unknown as SessionViews;
    return { session, views, sendWhenRunning };
  }

  it("is the same talk as the draft's session: what was said last, and what you ask goes there", async () => {
    const { session, views, sendWhenRunning } = withTalk();
    const drafts = await bench(views);
    vi.spyOn(drafts, "talk").mockResolvedValue("9");
    const talk = screen.getByRole("region", { name: "Claude" });
    expect(talk.textContent).toContain("Claude · the same talk as in the session");
    fireEvent.change(box(), { target: { value: "Put the week's total over the bars" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(sendWhenRunning).toHaveBeenCalledWith("9", "Put the week's total over the bars"));
    await waitFor(() => expect(box().value).toBe(""));
    expect(talk.textContent).toContain("You Put the week's total over the bars");
    session.starts();
    session.writes("The total is over the bars now.");
    expect(within(talk).getByText("The total is over the bars now.")).toBeTruthy();
  });

  it("keeps your words in the box when they can't be sent, and says why", async () => {
    const { views } = withTalk();
    const drafts = await bench(views);
    vi.spyOn(drafts, "talk").mockRejectedValue(new Error("Claude Code no longer has this talk"));
    fireEvent.change(box(), { target: { value: "Mark the worst day" } });
    fireEvent.click(button(/^Send/));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't ask Claude: Claude Code no longer has this talk",
    );
    expect(box().value).toBe("Mark the worst day");
  });

  it("says it in the window when your words couldn't be sent and you had left", async () => {
    const { views } = withTalk();
    const drafts = await bench(views);
    let fails: (err: Error) => void = () => undefined;
    vi.spyOn(drafts, "talk").mockReturnValue(new Promise((_, no) => void (fails = no)));
    fireEvent.change(box(), { target: { value: "Mark the worst day" } });
    fireEvent.click(button(/^Send/));
    await settle();
    fireEvent.click(button("Elsewhere"));
    fails(new Error("Claude Code no longer has this talk"));
    await waitFor(() =>
      expect(notice).toHaveBeenCalledWith("Couldn't ask Claude: Claude Code no longer has this talk"),
    );
  });

  it("supports regular-session Stop, Send instead, queued messages, and AskedBand in Talk", async () => {
    const { session, views, sendWhenRunning } = withTalk();
    const drafts = await bench(views);
    vi.spyOn(drafts, "talk").mockResolvedValue("9");
    const send = vi.spyOn(session.claude, "send");

    // Busy turn shows Stop, queues follow-up messages with Delete / Send now, and lets Escape interrupt without leaving.
    act(() => session.claude.sendChat("Draw bars"));
    session.starts();
    expect(button(/^Stop/)).toBeTruthy();
    act(() => session.claude.sendChat("One more tweak"));
    expect(screen.getByText("One more tweak")).toBeTruthy();
    fireEvent.click(button("Delete"));
    expect(screen.queryByText("One more tweak")).toBeNull();
    box().focus();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(send).toHaveBeenCalledWith({ type: "interrupt" });
    expect(screen.getByRole("region", { name: "Make a template" })).toBeTruthy();

    // Clicking Stop also interrupts an active turn.
    act(() => session.claude.sendChat("Another pass"));
    session.starts();
    fireEvent.click(button(/^Stop/));
    expect(send).toHaveBeenCalledWith({ type: "interrupt" });

    // An open card switches Send to Send instead (secondary) and forwards instead=true when sending text.
    session.card("approval");
    expect(button(/^Send instead/).getAttribute("data-variant")).toBe("secondary");
    fireEvent.change(box(), { target: { value: "Skip running that command" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(sendWhenRunning).toHaveBeenCalledWith("9", "Skip running that command", [], true));
  });

  it("renders AskedBand in Talk when the session ended its turn asking you", async () => {
    const session = running();
    const info = {
      id: "9",
      cwd: FOLDER,
      makes: LATE_ID,
      startedBy: "coord-1",
      title: "New template",
      state: "running",
      startedAt: 0,
      asked: { question: "Include refunded orders too?", answers: ["Yes, include them", "No"], at: NOW },
    };
    const snaps = [{ info, ring: "waiting", status: "Asked you" } as unknown as SessionSnapshot];
    const sendWhenRunning = vi.fn(async (_id: string, text: string) => {
      act(() => session.claude.sendChat(text));
    });
    const views = {
      subscribe: () => () => undefined,
      getSnapshot: () => snaps,
      client: () => session.claude,
      sendWhenRunning,
    } as unknown as SessionViews;
    const drafts = await bench(views);
    vi.spyOn(drafts, "talk").mockResolvedValue("9");
    expect(screen.getByText("Include refunded orders too?")).toBeTruthy();
    fireEvent.click(button("Yes, include them"));
    await waitFor(() => expect(sendWhenRunning).toHaveBeenCalledWith("9", "Yes, include them"));
  });

  it("shows what MoonVane told the session as no words of yours", async () => {
    const { session, views } = withTalk();
    await bench(views);
    act(() => void session.claude.sendChat("Mark the worst day"));
    session.noted("The user changed the source.");
    expect(screen.getByRole("region", { name: "Claude" }).textContent).toContain("You Mark the worst day");
  });

  it("answers what Claude waits on here too", async () => {
    const { session, views } = withTalk();
    await bench(views);
    session.card("approval");
    const send = vi.spyOn(session.claude, "send");
    fireEvent.click(button(/^Allow(?! ·)/));
    expect(send).toHaveBeenCalledWith({ type: "answer", id: "c1", answer: expect.anything() });
  });

  const emptySnaps: SessionSnapshot[] = [];

  it("begins a new draft from a surface in a live session, previewing it on the right without running code", async () => {
    const live = [
      {
        sessionId: "s1",
        sessionTitle: "How orders ship",
        cwd: FOLDER,
        surfaceId: "ships",
        title: "How an order ships",
        dsl: 'surface "ships" title="How an order ships" {\n  text "Packed, then sent."\n}\n',
        openedAt: 20,
      },
      {
        sessionId: "s1",
        sessionTitle: "How orders ship",
        cwd: FOLDER,
        surfaceId: "map",
        title: "Store map",
        dsl: 'surface "map" title="Store map" {\n  sandbox "<script>parent.ran = true</script>" label="A map"\n}\n',
        openedAt: 10,
      },
    ];
    const views = {
      subscribe: () => () => undefined,
      getSnapshot: () => emptySnaps,
      liveSurfaces: () => live,
    } as unknown as SessionViews;
    const drafts = await open({ at: { making: { draft: null } }, views });
    fireEvent.click(button("Start from a surface"));
    const search = await screen.findByRole("searchbox", { name: "Search surfaces and templates" });
    // First item previews live in the right panel.
    expect(await within(picture()).findByText("Packed, then sent.")).toBeTruthy();
    // Moving to a drawing with code previews safely without creating an iframe.
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(await within(picture()).findByText(/Previewing “Store map”/)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    // Moving back up and pressing Enter creates a draft from that surface.
    fireEvent.keyDown(search, { key: "ArrowUp" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(await screen.findByText("Packed, then sent.")).toBeTruthy();
    expect(within(picture()).getByText("Packed, then sent.")).toBeTruthy();
    const list = await drafts.list();
    expect(list[0]).toMatchObject({ title: "How an order ships", drawn: true });
  });

  it("replaces an existing draft's drawing from a picked surface and restores it with Put mine back", async () => {
    const live = [
      {
        sessionId: "s1",
        sessionTitle: "How orders ship",
        cwd: FOLDER,
        surfaceId: "dispatch",
        title: "Weekly dispatch flow",
        dsl: 'surface "dispatch" title="Weekly dispatch flow" {\n  text "Packed, then sent."\n}\n',
        openedAt: 20,
      },
    ];
    const views = {
      subscribe: () => () => undefined,
      getSnapshot: () => emptySnaps,
      liveSurfaces: () => live,
    } as unknown as SessionViews;
    await bench(views);
    expect(await within(picture()).findByText("Wednesday stands out: the van came two hours late.")).toBeTruthy();
    fireEvent.click(button("Start from a surface"));
    const option = await screen.findByRole("option", { name: /Weekly dispatch flow/ });
    fireEvent.click(option);
    expect(await within(picture()).findByText("Packed, then sent.")).toBeTruthy();
    expect(
      screen.getAllByText("Started from “Weekly dispatch flow”.").some((el) => el.closest('[role="status"]')),
    ).toBe(true);
    fireEvent.click(button("Put mine back"));
    expect(await within(picture()).findByText("Wednesday stands out: the van came two hours late.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Put mine back" })).toBeNull();
  });

  it("never offers or reads templates from an untrusted project folder", async () => {
    const base = libraryShelves(NOW);
    const untrusted = {
      folder: "/Users/me/Projects/untrusted-app",
      trusted: false,
      templates: [
        {
          file: "secret.kdl",
          name: "Untrusted template",
          when: "Should never show",
          told: true,
          changed: NOW,
          used: null,
          problem: null,
        },
      ],
      macros: [],
      tokens: [],
      problems: [],
    };
    installBridge({
      ...nothing,
      templates: {
        shelves: { ...base.shelves, projects: [...base.shelves.projects, untrusted] },
        sources: { ...base.sources, "secret.kdl": 'surface "s" title="Secret" { text "nope" }' },
      },
      templateDrafts: shopDrafts(NOW),
    });
    const { templates } = window.moonvane;
    const read = vi.spyOn(templates, "read");
    const views = {
      subscribe: () => () => undefined,
      getSnapshot: () => emptySnaps,
      liveSurfaces: () => [],
    } as unknown as SessionViews;
    renderInApp(<Library from={{ ...LIBRARY_START, shelf: "drafts", making: { draft: null } }} views={views} />, {
      settings: withCodeDrawings(true),
      templates,
    });
    await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
    fireEvent.click(button("Start from a surface"));
    const listbox = await screen.findByRole("listbox", { name: "Surfaces and templates" });
    expect(within(listbox).getByRole("option", { name: /Late orders by week/ })).toBeTruthy();
    expect(within(listbox).queryByRole("option", { name: /Untrusted template/ })).toBeNull();
    expect(read).not.toHaveBeenCalledWith(expect.objectContaining({ file: "secret.kdl" }), expect.anything());
  });

  it("uses the active or default provider's name across Library templates, New template, and draft Talk", async () => {
    installBridge({ ...nothing, templates: libraryShelves(NOW), templateDrafts: shopDrafts(NOW) });
    const { templates, templateDrafts: drafts } = window.moonvane;
    const views = new SessionViews();
    const { rerender } = renderInApp(
      <LibraryView
        at={{ ...LIBRARY_START, shelf: "all" }}
        templates={templates}
        mac={false}
        now={NOW}
        onAt={vi.fn()}
        onSettings={vi.fn()}
        use={{ inNew: vi.fn(), last: undefined, notice }}
        maker={{
          drafts,
          views,
          folder: FOLDER,
          defaultProvider: "antigravity",
          pickFolder,
          onSession,
          keyOf: () => undefined,
          notice,
        }}
      />,
      { settings: withCodeDrawings(true), templates },
    );
    await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
    expect(screen.getByText("Antigravity is told of it in new sessions")).toBeTruthy();

    rerender(
      <LibraryView
        at={{ ...LIBRARY_START, shelf: "drafts", making: { draft: null } }}
        templates={templates}
        mac={false}
        now={NOW}
        onAt={vi.fn()}
        onSettings={vi.fn()}
        use={{ inNew: vi.fn(), last: undefined, notice }}
        maker={{
          drafts,
          views,
          folder: FOLDER,
          defaultProvider: "antigravity",
          pickFolder,
          onSession,
          keyOf: () => undefined,
          notice,
        }}
      />,
    );
    expect(screen.getByText(/Antigravity works in/)).toBeTruthy();
    expect(screen.getByText("Say what the template should show, and Antigravity draws it here.")).toBeTruthy();
    expect(screen.getByText("ask Antigravity")).toBeTruthy();

    rerender(
      <LibraryView
        at={{ ...LIBRARY_START, shelf: "drafts", making: { draft: LATE_ID } }}
        templates={templates}
        mac={false}
        now={NOW}
        onAt={vi.fn()}
        onSettings={vi.fn()}
        use={{ inNew: vi.fn(), last: undefined, notice }}
        maker={{
          drafts,
          views,
          folder: FOLDER,
          defaultProvider: "antigravity",
          pickFolder,
          onSession,
          keyOf: () => undefined,
          notice,
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Antigravity" })).toBeTruthy();

    const session = running([], "antigravity");
    const info = {
      id: "s1",
      cwd: FOLDER,
      makes: LATE_ID,
      provider: "antigravity" as const,
      title: "New template",
      state: "running",
      startedAt: 0,
    };
    const snaps = [{ info, ring: "idle", status: "Idle" } as unknown as SessionSnapshot];
    const withSession = {
      subscribe: () => () => undefined,
      getSnapshot: () => snaps,
      client: () => session.claude,
      liveSurfaces: () => [],
    } as unknown as SessionViews;
    rerender(
      <LibraryView
        at={{ ...LIBRARY_START, shelf: "drafts", making: { draft: LATE_ID } }}
        templates={templates}
        mac={false}
        now={NOW}
        onAt={vi.fn()}
        onSettings={vi.fn()}
        use={{ inNew: vi.fn(), last: undefined, notice }}
        maker={{
          drafts,
          views: withSession,
          folder: FOLDER,
          defaultProvider: "antigravity",
          pickFolder,
          onSession,
          keyOf: () => undefined,
          notice,
        }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Antigravity · the same talk as in the session" })).toBeTruthy();

    // An open QuestionCard inside Talk shows the provider band and lets keyboard 1 + Mod+Enter answer it
    // without MakeView stealing Mod+Enter for Ask.
    const sent: unknown[] = [];
    const origSend = session.claude.send.bind(session.claude);
    session.claude.send = (msg) => {
      sent.push(msg);
      return origSend(msg);
    };
    session.card({
      id: "q-1",
      kind: "question",
      questions: [
        {
          question: "Which issues should the template show?",
          header: "Scope",
          multiSelect: false,
          options: [
            { label: "(Recommended) Free plus stale", description: "" },
            { label: "Free only", description: "" },
          ],
        },
      ],
    });
    expect(screen.getByText("Antigravity has a question")).toBeTruthy();
    expect(screen.getByText("Which issues should the template show?")).toBeTruthy();
    key("1");
    key("Mod+Enter");
    expect(sent).toContainEqual({
      type: "answer",
      id: "q-1",
      answer: { answers: { "Which issues should the template show?": "(Recommended) Free plus stale" } },
    });
  });
});
