// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { FOLDER } from "../../../src/renderer/example/demo-data.js";
import { libraryShelves } from "../../../src/renderer/example/library-data.js";
import { LibraryView } from "../../../src/renderer/library/LibraryView.js";
import { editIn, LIBRARY_START, type LibraryAt } from "../../../src/renderer/library/place.js";
import { SessionViews } from "../../../src/renderer/session/session-views.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { TemplateRef } from "../../../src/shared/templates.js";
import { pressKey } from "../../helpers/press-key.js";
import { rightClick } from "../../helpers/right-click.js";
import { renderInApp, withCodeDrawings } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";

beforeAll(keepFocus);
beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "moonvane");
});

const NOW = Date.UTC(2026, 11, 31, 12);
const nothing: BridgeData = { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
const LATE: TemplateRef = { shelf: "project", folder: FOLDER, file: "late-orders-by-week.kdl" };
const notice = vi.fn();
const onSession = vi.fn();
beforeEach(() => void [notice, onSession].map((fn) => fn.mockClear()));

function Library({ from }: { from: LibraryAt }) {
  const [at, setAt] = useState(from);
  const { templates, templateDrafts: drafts } = window.moonvane;
  return (
    <LibraryView
      {...{ at, templates, mac: false, now: NOW }}
      onAt={setAt}
      onSettings={vi.fn()}
      use={{ inNew: vi.fn(), last: undefined, notice }}
      maker={{
        ...{ drafts, views: new SessionViews(), folder: "/Users/me/Projects/shop-api", onSession, notice },
        ...{ pickFolder: async () => null, keyOf: () => undefined },
      }}
    />
  );
}

/** The Library on the example's shelves, with a source of your own for some of its files. */
async function open(given: { sources?: Record<string, string>; from?: Partial<LibraryAt> } = {}) {
  const { shelves, sources } = libraryShelves(NOW);
  installBridge({ ...nothing, templates: { shelves, sources: { ...sources, ...given.sources } } });
  const { templates, templateDrafts: drafts } = window.moonvane;
  renderInApp(<Library from={{ ...LIBRARY_START, ...given.from }} />, { settings: withCodeDrawings(true), templates });
  await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
  /** Another program writes the template's file. */
  const outside = (text: string) =>
    (templates as unknown as { save: (at: TemplateRef, text: string) => Promise<void> }).save(LATE, text);
  return { templates, drafts, outside };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const key = (name: string) => act(() => pressKey(name, document.activeElement ?? document.body, { mac: false }));
const row = (name: string) => screen.getByRole("button", { name });
const source = () => screen.findByRole("textbox", { name: /^Source of/ });
const picture = () => screen.getByRole("complementary", { name: "Picture" });
const panel = () => screen.getByRole("complementary", { name: "Template" });
const head = () => document.querySelector(".kd-make-head h2")?.textContent;
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const writes = async (text: string) => {
  const field = await source();
  fireEvent.keyDown(field, { key: "a", ctrlKey: true });
  fireEvent.paste(field, { clipboardData: { getData: (type: string) => (type === "text/plain" ? text : "") } });
};
/** Opens the first template to change it, and adds a line under its bars. */
async function changed() {
  const s = await open();
  const was = await s.templates.read(LATE);
  key("e");
  await waitFor(async () => expect((await source()).textContent).toContain("Late orders by week"));
  const text = was.replace(/\}\s*$/, '  text "28 orders were late in all."\n}\n');
  await writes(text);
  expect(await within(picture()).findByText("28 orders were late in all.")).toBeTruthy();
  await waitFor(async () => expect((await s.drafts.list())[0]?.untouched).toBe(false));
  return { ...s, was, text };
}

describe("changing a template", () => {
  it("opens it with its key as a draft on its source, where nothing is changed yet", async () => {
    const { templates, drafts } = await open();
    expect(button(/^Edit/).textContent).toBe("EditE");
    key("e");
    const field = await source();
    await waitFor(() => expect(field.textContent).toContain("# template: Late orders by week"));
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(head()).toBe("Edit template · nothing changed yet");
    expect(picture().textContent).toContain(
      ".moonvane/surfaces/late-orders-by-week.kdl · follows the source as you type",
    );
    expect(within(picture()).getByRole("heading", { name: "How it looks, with example numbers" })).toBeTruthy();
    expect([button(/^Save/), button("Discard the change")]).toMatchObject([{ disabled: true }, { disabled: true }]);
    // Nothing to come back to: no draft shows, and leaving goes back to the template.
    key("Escape");
    await waitFor(() => expect(document.activeElement).toBe(row("Late orders by week")));
    expect(screen.queryByRole("radio", { name: /^Drafts/ })).toBeNull();
    expect(panel().textContent).not.toContain("A change to it waits");
    expect(await drafts.edit(LATE)).toBe((await drafts.list())[0]?.id);
    expect(await templates.read(LATE)).toContain("# template: Late orders by week");
  });

  it("opens it from its button and its menu too, and says why it couldn't", async () => {
    const { drafts } = await open();
    const edit = vi.spyOn(drafts, "edit").mockRejectedValueOnce(new Error("There is no template `late.kdl`"));
    fireEvent.click(button(/^Edit/));
    const why = "Couldn't open the template to change it: There is no template `late.kdl`";
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(why));
    const menu = await rightClick(row("Open questions"), /Open questions/);
    menu.pick(/^Edit/);
    expect(await source()).toBeTruthy();
    expect(edit).toHaveBeenLastCalledWith({ shelf: "own", file: "open-questions.kdl" });
    expect(picture().textContent).toContain("Yours · open-questions.kdl");
  });

  it("shows no source to write in before it has read the draft", async () => {
    const { templates, drafts } = await open();
    const was = await templates.read(LATE);
    const id = await drafts.edit(LATE);
    await act(() => drafts.write(id, `${was}\n`));
    const read = drafts.read;
    const answers: (() => void)[] = [];
    const spy = vi
      .spyOn(drafts, "read")
      .mockImplementation((of) => new Promise((done) => void answers.push(() => done(read(of)))));
    key("e");
    await screen.findByText("Edit template · changed, kept as a draft");
    await waitFor(() => expect(spy).toHaveBeenCalledWith(id));
    expect(screen.queryByRole("textbox", { name: /^Source of/ })).toBeNull();
    act(() => {
      for (const answer of answers.splice(0)) answer();
    });
    const field = await source();
    expect(field.textContent).toContain("# template: Late orders by week");
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("draws with the kit's macros as they are now, when those change", async () => {
    const uses = '# template: Late orders by week\nsurface "late" title="Late" {\n  total n="28"\n}\n';
    const { shelves, sources } = libraryShelves(NOW);
    installBridge({ ...nothing, templates: { shelves, sources: { ...sources, [LATE.file]: uses } } });
    const { templates, templateDrafts: drafts } = window.moonvane;
    const list = drafts.list;
    let macros: string | null = null;
    vi.spyOn(drafts, "list").mockImplementation(async () => (await list()).map((d) => ({ ...d, macros })));
    renderInApp(<Library from={LIBRARY_START} />, { settings: withCodeDrawings(true), templates });
    await waitFor(() => expect(row("Late orders by week")).toBeTruthy());
    key("e");
    expect(await screen.findByText(/^Save waits until line 3 is right/)).toBeTruthy();
    macros = 'define "total" params=["n"] {\n  text $param.n\n}\n';
    // Main has the window list the drafts again, and the draft itself is as it was.
    await act(() => templates.tell({ shelf: "own", file: "open-questions.kdl" }, true));
    expect(await within(picture()).findByText("28")).toBeTruthy();
    expect(screen.queryByText(/^Save waits/)).toBeNull();
  });

  it("shows the change in the picture and saves it in the template's place", async () => {
    const { templates, drafts, text } = await changed();
    expect(head()).toBe("Edit template · changed, kept as a draft");
    key("Mod+S");
    const said = "Saved “Late orders by week”. What it held before is in the system's trash.";
    expect(await screen.findByText(said)).toBeTruthy();
    expect(await templates.read(LATE)).toBe(text);
    expect(await drafts.list()).toEqual([]);
    await waitFor(() => expect(row("Late orders by week").getAttribute("aria-current")).toBe("true"));
    expect(await within(panel()).findByText("28 orders were late in all.")).toBeTruthy();
  });

  it("names the line of a mistake, and waits with Save", async () => {
    const { templates, was } = await changed();
    await writes(was.replace(/\}\s*$/, '  txt "28"\n}\n'));
    const line = was.trimEnd().split("\n").length;
    expect((await source()).querySelector("[data-mistake] + .kd-make-mistake")?.textContent).toBe(
      "Column 3: Unknown primitive 'txt'",
    );
    const waits = `Save waits until line ${line} is right. Until then the template on its shelf stays as it was.`;
    expect(screen.getByText(waits)).toBeTruthy();
    expect(button(/^Save/)).toHaveProperty("disabled", true);
    key("Mod+S");
    expect(await templates.read(LATE)).toBe(was);
  });

  it("keeps the change in Drafts when you leave, and the template says so, with Save and Discard", async () => {
    const { templates, drafts, was, text } = await changed();
    key("Escape");
    const says = () => row("Late orders by week").closest("li")?.textContent;
    await waitFor(() => expect(says()).toContain("A change waits in Drafts"));
    expect(screen.getByRole("radio", { name: "Drafts · 1" })).toBeTruthy();
    const waits = within(panel()).getByRole("region", { name: "A change to it" });
    expect(waits.textContent).toBe("A change to it waits in DraftsDiscardSave itCtrlS");
    expect(await templates.read(LATE)).toBe(was);
    // Edit goes on with it.
    key("e");
    const field = await source();
    await waitFor(() => expect(field.textContent).toContain("28 orders were late in all."));
    // Waiting for focus also ensures MakeTemplate's mount effects (including useMakeKeys) have flushed before Escape.
    await waitFor(() => expect(document.activeElement).toBe(field));
    key("Escape");
    await waitFor(() => expect(document.activeElement).toBe(row("Late orders by week")));
    key("Mod+S");
    await waitFor(async () => expect(await templates.read(LATE)).toBe(text));
    expect(await drafts.list()).toEqual([]);
    await waitFor(() => expect(says()).not.toContain("A change waits in Drafts"));
  });

  it("lets go of a change, from the view and from the template's panel", async () => {
    const { templates, drafts, was } = await changed();
    fireEvent.click(button("Discard the change"));
    const said = "Discarded the change to “Late orders by week”. The draft is in the system's trash.";
    expect(await screen.findByText(said)).toBeTruthy();
    expect(await drafts.list()).toEqual([]);
    const id = await drafts.edit(LATE);
    await act(() => drafts.write(id, was.replace("late.", "late, and why.")));
    fireEvent.click(await within(panel()).findByRole("button", { name: "Discard" }));
    await waitFor(async () => expect(await drafts.list()).toEqual([]));
    expect(await templates.read(LATE)).toBe(was);
  });

  it("compares both versions side by side when changed outside, and lets you keep both as a new template", async () => {
    const { templates, drafts, outside } = await changed();
    await act(() =>
      outside('# template: Late orders by week\nsurface "late" title="Theirs" {\n  text "Updated on disk."\n}\n'),
    );
    fireEvent.click(button(/^Save/));
    const compare = await screen.findByRole("region", { name: "Compare both versions" });
    expect(screen.getByText("Changed on disk since you started.").closest('[role="status"]')).toBeTruthy();
    expect(within(compare).getByText("Your draft")).toBeTruthy();
    expect(within(compare).getByText("On disk")).toBeTruthy();
    expect(within(compare).getByText("Updated on disk.")).toBeTruthy();
    expect(button(/^Save/)).toHaveProperty("disabled", true);
    expect(await templates.read(LATE)).toContain("Theirs");
    const save = vi.spyOn(drafts, "save");
    fireEvent.click(within(compare).getByRole("button", { name: "Keep both" }));
    const sheet = await screen.findByRole("dialog", { name: "Save as template" });
    // It begins with what the draft says of itself, and not with the surface's title alone.
    const says = (name: string) => within(sheet).getByRole<HTMLInputElement>("textbox", { name }).value;
    expect(says("Name")).toBe("Late orders by week");
    expect(says("When to use it")).toBe("Shipped and late orders a day as bars, and the day that stands out.");
    fireEvent.change(within(sheet).getByRole("textbox", { name: "Name" }), { target: { value: "Late, with a total" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(save.mock.calls[0]?.[2]).toMatchObject({ name: "Late, with a total" }));
    await waitFor(async () => expect(await drafts.list()).toEqual([]));
  });

  it("lets you keep yours over the disk version, and checks again if disk changed a third time", async () => {
    const { templates, drafts, outside, text } = await changed();
    await act(() => outside('# template: Late orders by week\nsurface "late" title="Theirs" {\n  text "V2"\n}\n'));
    fireEvent.click(button(/^Save/));
    const compare = await screen.findByRole("region", { name: "Compare both versions" });
    expect(within(compare).getByText("V2")).toBeTruthy();
    // Disk changes again before clicking Keep mine: refuses and refreshes the comparison.
    await act(() => outside('# template: Late orders by week\nsurface "late" title="Theirs" {\n  text "V3"\n}\n'));
    fireEvent.click(within(compare).getByRole("button", { name: "Keep mine" }));
    expect((await screen.findByRole("alert")).textContent).toContain("It changed again on disk while you looked.");
    expect(await within(compare).findByText("V3")).toBeTruthy();
    // Confirming Keep mine now saves over V3.
    fireEvent.click(within(compare).getByRole("button", { name: "Keep mine" }));
    await waitFor(async () => expect(await templates.read(LATE)).toBe(text));
    expect(await drafts.list()).toEqual([]);
  });

  it("lets you keep the disk version and discard your draft", async () => {
    const { templates, drafts, outside } = await changed();
    await act(() => outside('# template: Late orders by week\nsurface "late" title="Theirs" {\n  text "Kept"\n}\n'));
    fireEvent.click(button(/^Save/));
    const compare = await screen.findByRole("region", { name: "Compare both versions" });
    fireEvent.click(within(compare).getByRole("button", { name: "Keep theirs" }));
    await waitFor(async () => expect(await drafts.list()).toEqual([]));
    expect(await templates.read(LATE)).toContain("Kept");
  });

  it("says on the shelf that a change couldn't be saved, and where it can be", async () => {
    const { outside } = await changed();
    key("Escape");
    await act(() => outside('surface "late" title="Theirs" {\n}\n'));
    fireEvent.click(await within(panel()).findByRole("button", { name: /^Save it/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("outside MoonVane since you began");
    expect(alert.textContent).toContain("Open the change to save it as a new template.");
  });

  it("is a change on the Drafts shelf, which can't open as a session before you asked for something", async () => {
    await changed();
    key("Escape");
    fireEvent.click(await screen.findByRole("radio", { name: "Drafts · 1" }));
    const draft = screen.getByRole("complementary", { name: "Draft" });
    expect(draft.textContent).toContain("A change to .moonvane/surfaces/late-orders-by-week.kdl · changed");
    expect(row("Late orders by week").closest("li")?.textContent).toContain("A change, not saved yet");
    expect(within(draft).queryByRole("button", { name: /^Open as a session/ })).toBeNull();
    const menu = await rightClick(row("Late orders by week"), /Late orders by week/);
    expect(menu.rows).toEqual(["Open as a view↵", "SaveCtrlS", "Discard the changeCtrl⌫"]);
  });

  it("begins the talk with what you ask, in the template's own project, and not without words", async () => {
    const { drafts } = await changed();
    const talk = vi.spyOn(drafts, "talk").mockResolvedValue("9");
    expect(screen.getByText(/^Claude works in .*, the template's project, and can use its macros/)).toBeTruthy();
    expect(button(/^Send/)).toHaveProperty("disabled", true);
    expect(button(/^Send/).getAttribute("data-variant")).toBe("secondary");
    expect(screen.queryByRole("button", { name: /^Show as a session/ })).toBeNull();
    fireEvent.change(box(), { target: { value: "Mark the worst day" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(talk).toHaveBeenCalledWith(expect.any(String), FOLDER, "Mark the worst day"));
    await waitFor(() => expect(box().value).toBe(""));
  });

  it("says what is settled of the template, and goes to the source for what its file says", async () => {
    await changed();
    fireEvent.click(screen.getByRole("radio", { name: "Steps" }));
    const says = [...document.querySelectorAll(".kd-make-lines > li")].map((li) => li.textContent);
    expect(says[0]).toBe("What it is forShipped and late orders a day as bars, and the day that stands out.Change");
    expect(says.at(-1)).toBe("Name and shelfLate orders by week, in shop-web.");
    expect(document.querySelector(".kd-make-steps")).toBeNull();
    fireEvent.click(button("Change what it is for"));
    expect(await source()).toBeTruthy();
  });

  it("draws a template that uses its kit's macros, and finds no mistake in it", async () => {
    const uses = '# template: Late orders by week\nsurface "late" title="Late" {\n  stat label="Late" value="28"\n}\n';
    await open({ sources: { [LATE.file]: uses } });
    key("e");
    expect(await within(await waitFor(picture)).findByText("28")).toBeTruthy();
    expect(screen.queryByText(/^Save waits/)).toBeNull();
    await writes(uses.replace("28", "29"));
    expect(await within(picture()).findByText("29")).toBeTruthy();
    expect(button(/^Save/)).toHaveProperty("disabled", false);
  });

  it("goes to the template on every shelf when you leave one that another view opened", async () => {
    const { shelves, sources } = libraryShelves(NOW);
    installBridge({ ...nothing, templates: { shelves, sources } });
    const { templates, templateDrafts: drafts } = window.moonvane;
    const id = await drafts.edit({ shelf: "own", file: "open-questions.kdl" });
    const { view: _, ...from } = editIn(id, { shelf: "own", file: "open-questions.kdl" });
    renderInApp(<Library from={from} />, { settings: withCodeDrawings(true), templates });
    const field = await source();
    await waitFor(() => expect(document.activeElement).toBe(field));
    key("Escape");
    await waitFor(() => expect(row("Open questions").getAttribute("aria-current")).toBe("true"));
    expect(screen.getByRole("radio", { name: "All · 5" })).toMatchObject({ ariaChecked: "true" });
  });
});
