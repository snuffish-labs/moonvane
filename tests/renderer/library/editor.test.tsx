// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { FOLDER } from "../../../src/renderer/example/demo-data.js";
import { libraryShelves } from "../../../src/renderer/example/library-data.js";
import { LibraryView } from "../../../src/renderer/library/LibraryView.js";
import { LIBRARY_START, type TemplateEdit } from "../../../src/renderer/library/place.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { TemplatesBridge } from "../../../src/shared/ipc.js";
import type { Template } from "../../../src/shared/templates.js";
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
const SHIPS = 'surface "ships" title="How an order ships" {\n  text "Packed, then sent"\n}';
const BROKEN = 'surface "returns" title="Returns" {\n  nonsense "y"\n}';
const ships = { shelf: "project", folder: FOLDER, file: "ships.kdl" } as const;
const one = (file: string, name: string, over: Partial<Template> = {}): Template => ({
  ...{ file, name, when: null, told: true, changed: NOW, used: null, problem: null },
  ...over,
});

/** The example's bridge with a shop whose kit has a template that is fine and one with a mistake. */
function shop(more: Record<string, string> = {}): TemplatesBridge {
  const kept = libraryShelves(NOW);
  const broken = one("returns.kdl", "Returns", { problem: { message: "Unknown primitive", line: 2, col: 3 } });
  const extra = Object.keys(more).map((file) => one(file, file));
  const templates = [one("ships.kdl", "How an order ships"), broken, ...extra];
  installBridge({
    ...nothing,
    templates: {
      shelves: { ...kept.shelves, projects: kept.shelves.projects.map((p) => ({ ...p, templates })) },
      sources: { ...kept.sources, "ships.kdl": SHIPS, "returns.kdl": BROKEN, ...more },
    },
  });
  return window.moonvane.templates;
}

/** The Library with the editor's draft kept beside it, as the window keeps it. */
function Library({ templates }: { templates: TemplatesBridge }) {
  const [at, setAt] = useState(LIBRARY_START);
  const [edit, onEdit] = useState<TemplateEdit | null>(null);
  const use = { inNew: vi.fn(), last: undefined, notice: vi.fn() };
  const onSettings = vi.fn();
  return <LibraryView {...{ templates, at, onSettings, use, edit, onEdit }} mac={false} now={NOW} onAt={setAt} />;
}

const row = (name: string) => screen.getByRole("button", { name });
const key = (name: string) => act(() => pressKey(name, document.activeElement ?? document.body, { mac: false }));
const source = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Source of / });
const picture = () => screen.getByRole("complementary", { name: "Picture" });
const write = (text: string) => fireEvent.change(source(), { target: { value: text } });
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Save/ });

/** Opens the Library and the editor on `name`, with E. */
async function edit(name = "How an order ships", templates = shop(), codeDrawings = true) {
  renderInApp(<Library templates={templates} />, { settings: withCodeDrawings(codeDrawings) });
  await screen.findByRole("region", { name: "Library" });
  await waitFor(() => expect(screen.queryByText("Reading your templates…")).toBeNull());
  act(() => row(name).focus());
  key("E");
  await waitFor(() => expect(source()).toBeTruthy());
  return templates;
}

describe("the Library's editor", () => {
  it("opens the picked template's source with E, from its panel and from its menu, beside its picture", async () => {
    await edit();
    expect(screen.getByRole("region", { name: "Edit template" }).textContent).toContain(
      "Edit template · as its file has it",
    );
    expect(source().value).toBe(SHIPS);
    await waitFor(() => expect(document.activeElement).toBe(source()));
    expect(await within(picture()).findByText("Packed, then sent")).toBeTruthy();
    expect(picture().textContent).toContain("ships.kdl · follows the source as you type");
    expect(save().disabled).toBe(true);
    // Nothing changed, so Esc closes at once, and the Library is as it was.
    key("Escape");
    const panel = await screen.findByRole("complementary", { name: "Template" });
    // The keys go on from the template that was edited.
    await waitFor(() => expect(document.activeElement).toBe(row("How an order ships")));
    expect(within(panel).getByRole("button", { name: /^Edit/ }).textContent).toBe("EditE");
    fireEvent.click(within(panel).getByRole("button", { name: /^Edit/ }));
    await waitFor(() => expect(source().value).toBe(SHIPS));
    key("Escape");
    const menu = await rightClick(await screen.findByRole("button", { name: "How an order ships" }), /How an order/);
    menu.pick(/^Edit/);
    await waitFor(() => expect(source().value).toBe(SHIPS));
  });

  it("draws what is written as it is written, and changes no file until Save", async () => {
    const templates = await edit();
    write(SHIPS.replace("Packed, then sent", "Sent by bike"));
    expect(await within(picture()).findByText("Sent by bike")).toBeTruthy();
    expect(within(picture()).queryByText("Packed, then sent")).toBeNull();
    expect(screen.getByRole("region", { name: "Edit template" }).textContent).toContain("changed, not saved yet");
    expect(await templates.read(ships)).toBe(SHIPS);
    expect(save().textContent).toBe("SaveCtrlS");
    key("Mod+S");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Saved. What the file held before is in the trash."),
    );
    expect(await templates.read(ships)).toBe(SHIPS.replace("Packed, then sent", "Sent by bike"));
    expect(save().disabled).toBe(true);
    expect(source().value).toContain("Sent by bike");
  });

  it("names a mistake with its line, goes to it, and keeps the picture that could last be drawn", async () => {
    const templates = await edit();
    await within(picture()).findByText("Packed, then sent");
    const wrong = SHIPS.replace('  text "Packed, then sent"', '  text "Packed, then sent"\n  nonsense "y"');
    write(wrong);
    const mistake = await screen.findByRole("button", { name: /^Line 3, column 3: / });
    expect(screen.getByRole("list", { name: "1 mistake" })).toBeTruthy();
    const marked = [...document.querySelectorAll(".kd-library-source-numbers [data-mistake]")];
    expect(marked.map((n) => n.textContent)).toEqual(["3"]);
    expect(within(picture()).getByText("Packed, then sent")).toBeTruthy();
    fireEvent.click(mistake);
    expect(document.activeElement).toBe(source());
    expect(source().selectionStart).toBe(wrong.indexOf('nonsense "y"'));
    // Saved as it is, it says what main found wrong with it.
    vi.spyOn(templates, "write").mockResolvedValue({ message: "Unknown primitive", line: 3, col: 3 });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Saved, with what the file held before in the trash. No surface can start from it now. Line 3, column 3: Unknown primitive",
    );
    write(SHIPS);
    await waitFor(() => expect(screen.getByRole("list", { name: "No mistakes" })).toBeTruthy());
  });

  it("opens a template whose file has a mistake, with nothing drawn until it is fixed", async () => {
    await edit("Returns");
    expect(source().value).toBe(BROKEN);
    expect(screen.getByRole("button", { name: /^Line 2, column 3: / })).toBeTruthy();
    expect(picture().textContent).toContain("Nothing to draw until the source has no mistake.");
    write(BROKEN.replace('nonsense "y"', 'text "Sent back within a week"'));
    expect(await within(picture()).findByText("Sent back within a week")).toBeTruthy();
  });

  it("asks before it closes with changes that aren't saved, and Discard leaves the file as it was", async () => {
    const templates = await edit();
    write(SHIPS.replace("Packed, then sent", "Sent by bike"));
    key("Escape");
    const asks = screen.getByRole("alertdialog", { name: "Your changes aren't saved" });
    expect(document.activeElement).toBe(within(asks).getByRole("button", { name: /^Keep editing/ }));
    // Esc again stays, with what was written.
    key("Escape");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(source());
    expect(source().value).toContain("Sent by bike");
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("region", { name: "Edit template" })).toBeNull();
    expect(await screen.findByRole("button", { name: "How an order ships" })).toBeTruthy();
    expect(await templates.read(ships)).toBe(SHIPS);
  });

  it("follows the file while nothing is changed here, and says so when it changed under what you wrote", async () => {
    const templates = await edit();
    const theirs = SHIPS.replace("Packed, then sent", "Sent by van");
    await act(() => templates.write(ships, SHIPS, theirs));
    await waitFor(() => expect(source().value).toBe(theirs));
    expect(save().disabled).toBe(true);
    const mine = SHIPS.replace("Packed, then sent", "Sent by bike");
    write(mine);
    const again = theirs.replace("van", "train");
    await act(() => templates.write(ships, theirs, again));
    expect(await screen.findByText(/^The file changed outside MoonVane since you opened it\./)).toBeTruthy();
    expect(source().value).toBe(mine);
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByText(/^The file changed outside MoonVane/)).toBeNull());
    expect(await templates.read(ships)).toBe(mine);
  });

  it("answers to its keys' new keys alone when they are changed", async () => {
    bindKeys({ "library.edit": "F7", "library.save": "Mod+Shift+U" });
    const templates = shop();
    renderInApp(<Library templates={templates} />, { settings: withCodeDrawings(true) });
    await screen.findByRole("button", { name: "How an order ships" });
    act(() => row("How an order ships").focus());
    key("E");
    expect(screen.queryByRole("textbox", { name: /^Source of / })).toBeNull();
    key("F7");
    await waitFor(() => expect(source().value).toBe(SHIPS));
    const mine = SHIPS.replace("Packed, then sent", "Sent by bike");
    write(mine);
    key("Mod+S");
    expect(save().disabled).toBe(false);
    expect(save().textContent).toBe("SaveCtrl⇧U");
    key("Mod+Shift+U");
    await waitFor(() => expect(save().disabled).toBe(true));
    expect(await templates.read(ships)).toBe(mine);
  });

  it("says why it couldn't save, and keeps what was written", async () => {
    const templates = shop();
    vi.spyOn(templates, "write").mockRejectedValue(new Error("The trash can't be reached"));
    await edit("How an order ships", templates);
    write(SHIPS.replace("Packed, then sent", "Sent by bike"));
    key("Mod+S");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't save “How an order ships”: The trash can't be reached",
    );
    expect(source().value).toContain("Sent by bike");
    expect(save().disabled).toBe(false);
  });

  it.each([true, false])("never runs a drawing with code in the picture, with the setting %s", async (on) => {
    const code = `surface "stock" title="Stock" slot=stage {\nsandbox label="The storeroom" """\n<script>parent.postMessage({ ran: true }, "*")</script>\n"""\n}`;
    await edit("How an order ships", shop(), on);
    write(code);
    const figure = await within(picture()).findByRole("figure", { name: "The storeroom" });
    await waitFor(() =>
      expect(figure.textContent).toContain(
        on ? "A drawing with code doesn't run while you look through templates." : "Drawings with code are off.",
      ),
    );
    expect(document.querySelector("iframe")).toBeNull();
  });
});
