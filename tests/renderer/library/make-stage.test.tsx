// @vitest-environment jsdom

import { extractSurfaceSummary, parseAndValidateSurface, printedData } from "@moonvane/dsl";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../../src/renderer/example/bridge.js";
import { FOLDER } from "../../../src/renderer/example/demo-data.js";
import { LATE_DRAFT, LATE_ID, shopDrafts } from "../../../src/renderer/example/drafts-data.js";
import { libraryShelves } from "../../../src/renderer/example/library-data.js";
import { MakeStage } from "../../../src/renderer/library/make/MakeStage.js";
import { SessionView } from "../../../src/renderer/session/SessionView.js";
import { SURFACE_EVENTS } from "../../../src/renderer/session/surface-store.js";
import { dispatchSurfaceCommand } from "../../../src/renderer/surface/surface-commands.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { pressKey } from "../../helpers/press-key.js";
import { running } from "../../helpers/running-session.js";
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
type Drafts = NonNullable<BridgeData["templateDrafts"]>;
const BLANK = "2a1d3e4f-5b6c-4d7e-8f90-1a2b3c4d5e6f";
const blank = (): Drafts[number] => ({
  ...{
    id: BLANK,
    asked: "",
    of: null,
    untouched: false,
    folder: null,
    title: null,
    drawn: false,
    problem: null,
    unkept: null,
    changed: NOW,
  },
  ...{ dsl: "", shown: null, others: [], mine: false },
});

const acts = {
  ...{
    onRename: vi.fn(async () => undefined),
    onSession: vi.fn(),
    onView: vi.fn(),
    onDrafts: vi.fn(),
    notice: vi.fn(),
  },
};
beforeEach(() => void Object.values(acts).map((fn) => fn.mockClear()));

const QUESTION = 'surface "which" title="Which weeks" { text "Pick one" }';

/** The session that makes the draft `makes`, with the surface `draws` on its stage and a message box for its chat. */
async function open(given: { makes?: string; drafts?: Drafts; draws?: string; title?: string; tab?: string } = {}) {
  const { makes = LATE_ID, drafts = shopDrafts(NOW), draws, title = "New template", tab = "New template" } = given;
  installBridge({ ...nothing, templates: libraryShelves(NOW), templateDrafts: drafts });
  const { templates, templateDrafts } = window.moonvane;
  const session = running();
  let rev = 0;
  /** Claude opens `source` as a surface. */
  const shows = (source: string, waits = false) => {
    const { surface } = parseAndValidateSurface(source);
    if (!surface) throw new Error("The test's surface has an error");
    rev += 1;
    const summary = { ...extractSurfaceSummary(surface), wait: waits };
    const what = { id: surface.id, rev, surface, summary, data: printedData(source) };
    session.say({
      ...{ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, timestamp: rev },
      value: { ...what, asker: { kind: "main" }, openedAt: rev },
    });
  };
  const closes = (id: string) =>
    session.say({
      ...{ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, timestamp: ++rev },
      value: { id, status: "superseded", picks: [] },
    });
  const send = vi.spyOn(session.claude, "sendChat");
  const ui = (makesNow: string | undefined) => (
    <SessionView
      sessionId="9"
      client={session.claude}
      visible
      cwd={FOLDER}
      onReview={vi.fn()}
      starting={() => null}
      chat={(slot) => (
        <textarea aria-label="Message" value={slot.draft} onChange={(e) => slot.setDraft(e.target.value)} />
      )}
      making={
        makesNow === undefined
          ? undefined
          : (its) => (
              <MakeStage
                id={makesNow}
                drafts={templateDrafts}
                its={its}
                acts={{ ...acts, cwd: FOLDER, title }}
                mac={false}
              />
            )
      }
    />
  );
  // Keep initial mount and draft reads inside act so passive effects (such as useSaveKey) flush before open() returns.
  const view = await act(async () => {
    const rendered = renderInApp(ui(makes), { settings: withCodeDrawings(true), templates });
    if (draws) shows(draws);
    return rendered;
  });
  await screen.findByRole("tab", { name: tab });
  return { drafts: templateDrafts, session, shows, closes, send, goesOn: () => view.rerender(ui(undefined)) };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const radio = (name: string) => screen.getByRole("radio", { name });
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
const stage = () => screen.getByRole("region", { name: "Surface stage" });
const tabs = () => screen.getAllByRole("tab").map((t) => [t.textContent, t.getAttribute("aria-selected")]);
const step = () => stage().querySelector(".kd-make-steps > [aria-current]")?.textContent;
const key = (name: string) => act(() => pressKey(name, document.activeElement ?? document.body, { mac: false }));
/** Puts `text` in the source in place of what is there. */
const writes = (text: string) => {
  const source = within(stage()).getByRole("textbox", { name: /^Source of/ });
  fireEvent.keyDown(source, { key: "a", ctrlKey: true });
  fireEvent.paste(source, { clipboardData: { getData: (type: string) => (type === "text/plain" ? text : "") } });
};
const LATE = "Wednesday stands out: the van came two hours late.";

describe("the stage of a session that makes a template", () => {
  it("has the draft's surface with its steps, and tries it with other data without changing it", async () => {
    const { drafts } = await open({ draws: LATE_DRAFT });
    expect(tabs()).toEqual([["New template", "true"]]);
    expect(step()).toBe("3Try it");
    expect(stage().textContent).toContain("A draft, not saved yet");
    expect(stage().textContent).toContain("Asks for: week, a list, each with day, shipped and late; note, text.");
    // The ways to use any other surface again aren't a draft's.
    expect(screen.queryByRole("button", { name: "Save as template" })).toBeNull();
    fireEvent.click(radio("Week 51"));
    expect(within(stage()).getByText("Friday stands out: 14 of 70 were late.")).toBeTruthy();
    fireEvent.click(radio("Last week"));
    expect(within(stage()).getByText(LATE)).toBeTruthy();
    expect((await drafts.read(LATE_ID)).dsl).toBe(LATE_DRAFT);
  });

  it("shows the draft's steps, its source and what it asks for in the place of its surface", async () => {
    const { drafts } = await open({ draws: LATE_DRAFT });
    fireEvent.change(box(), { target: { value: "Also:" } });
    fireEvent.click(radio("Steps"));
    fireEvent.click(button("Change what it shows"));
    // What you were writing stays.
    expect(box().value).toBe("Also:\nChange what it shows: ");
    fireEvent.click(radio("Asks for"));
    expect(screen.getByText("note").closest("li")?.textContent).toBe("notetext");
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace("text $data.note", "text $data.late"));
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toContain("text $data.late"));
  });

  it("says when what Claude drew can't be kept in the draft", async () => {
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ draws: LATE_DRAFT, drafts: [{ ...late, unkept: "No space left on the disk" }] });
    expect(within(stage()).getByRole("alert").textContent).toBe(
      "Couldn't keep what Claude drew in the draft: No space left on the disk",
    );
  });

  it("waits with Name and save while the source has a mistake, and asks Claude to put it right", async () => {
    const { send } = await open({ draws: LATE_DRAFT });
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace("text $data.note", "txt $data.note"));
    expect(button(/^Name and save/)).toHaveProperty("disabled", true);
    fireEvent.click(radio("Picture"));
    expect(screen.getByText("How it looked before the mistake on line 4")).toBeTruthy();
    fireEvent.click(button("Fix line 4"));
    expect(send.mock.calls[0]?.[0]).toContain("txt $data.note");
  });

  it("names and saves on its key, and is a stage like any other from then on", async () => {
    const { drafts, goesOn } = await open({ draws: LATE_DRAFT });
    bindKeys({ "library.save": "F8" });
    await waitFor(() => expect(button(/^Name and save/).textContent).toContain("F8"));
    key("F8");
    expect(step()).toBe("4Name and save");
    fireEvent.click(button(/^Save/));
    await waitFor(() => expect(acts.notice).toHaveBeenCalledWith(expect.stringMatching(/^Saved/)));
    expect(await drafts.list()).toHaveLength(1);
    goesOn();
    expect(screen.queryByRole("tab", { name: "New template" })).toBeNull();
    expect(button("Save as template")).toBeTruthy();
  });

  it("starts over in a new draft with a talk of its own, and leaves this one in Drafts as it is", async () => {
    const { drafts } = await open({ draws: LATE_DRAFT });
    const talk = vi.spyOn(drafts, "talk");
    fireEvent.click(button("Start over"));
    await waitFor(() => expect(acts.onSession).toHaveBeenCalledOnce());
    const made = (await drafts.list()).find((d) => d.asked === "");
    expect(talk).toHaveBeenCalledExactlyOnceWith(made?.id, FOLDER);
    expect(acts.onRename).toHaveBeenCalledExactlyOnceWith("New template · Late orders by week");
    expect((await drafts.read(LATE_ID)).dsl).toBe(LATE_DRAFT);
    cleanup();
    Reflect.deleteProperty(window, "moonvane");
    // The new one says where the other went.
    await open({ makes: made?.id ?? "", drafts: [{ ...blank(), id: made?.id ?? "" }, ...shopDrafts(NOW)] });
    expect(stage().textContent).toContain("Late orders by week is in the Library's Drafts, as it was.");
    fireEvent.click(button("Show in Drafts"));
    expect(acts.onDrafts).toHaveBeenCalledExactlyOnceWith(LATE_ID);
  });

  it("keeps the name you gave the session when you start over, and says why it couldn't", async () => {
    const { drafts } = await open({ draws: LATE_DRAFT, title: "Late orders" });
    vi.spyOn(drafts, "talk").mockRejectedValueOnce(new Error("Claude Code isn't installed"));
    fireEvent.click(button("Start over"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start over: Claude Code isn't installed");
    fireEvent.click(button("Start over"));
    await waitFor(() => expect(acts.onSession).toHaveBeenCalledOnce());
    expect(acts.onRename).not.toHaveBeenCalled();
  });

  it("says that nothing is drawn in a draft you begin, and has nothing to save or start over", async () => {
    const { shows } = await open({ makes: BLANK, drafts: [blank()] });
    expect(tabs()).toEqual([["New template", "true"]]);
    expect(step()).toBe("1Describe");
    expect(within(stage()).getByText("A new draft")).toBeTruthy();
    for (const name of [/^Name and save/, "Start over"]) expect(button(name)).toHaveProperty("disabled", true);
    fireEvent.click(button(/^Show as a view/));
    expect(acts.onView).toHaveBeenCalledOnce();
    // A question Claude asks in a surface of its own comes before it, and its tab goes back to the draft.
    shows(QUESTION);
    expect(tabs()).toEqual([
      ["New template", "false"],
      ["Which weeks", "true"],
    ]);
    fireEvent.click(screen.getByRole("tab", { name: "New template" }));
    expect(within(stage()).getByText("A new draft")).toBeTruthy();
  });

  it("puts the draft behind a surface that Claude waits on, and one that a link or a key shows", async () => {
    const { shows } = await open({ makes: BLANK, drafts: [blank()] });
    shows(QUESTION);
    const draft = screen.getByRole("tab", { name: "New template" });
    fireEvent.click(draft);
    shows('surface "how" title="How" { text "Bars or lines" }', true);
    await waitFor(() => expect(draft.getAttribute("aria-selected")).toBe("false"));
    fireEvent.click(draft);
    expect(draft.getAttribute("aria-selected")).toBe("true");
    act(() => dispatchSurfaceCommand({ kind: "show-surface", id: "which" }, "9"));
    expect(screen.getByRole("tab", { name: "Which weeks" }).getAttribute("aria-selected")).toBe("true");
  });

  it("sends nothing of the surface with ⌘↵ while another side stands in its place", async () => {
    const { session } = await open({ draws: LATE_DRAFT });
    const reply = vi.spyOn(session.claude, "sendSurfaceReply");
    expect(button(/^Comment/)).toBeTruthy();
    fireEvent.click(radio("Source"));
    fireEvent.keyDown(within(stage()).getByRole("textbox", { name: /^Source of/ }), { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(radio("Source"), { key: "Enter", ctrlKey: true });
    expect(reply).not.toHaveBeenCalled();
    // Nor is there a way to comment on what you can't see.
    expect(screen.queryByRole("button", { name: /^Comment/ })).toBeNull();
  });

  it("keeps the source you write in its place while you give the surface another id", async () => {
    const { drafts, shows, closes } = await open({ draws: LATE_DRAFT });
    fireEvent.click(radio("Source"));
    const field = within(stage()).getByRole("textbox", { name: /^Source of/ });
    const renamed = LATE_DRAFT.replace('surface "late"', 'surface "later"');
    writes(renamed);
    expect(field.isConnected).toBe(true);
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toBe(renamed));
    // The session draws the one with the new id first, and then closes the other.
    shows(renamed);
    closes("late");
    expect(field.isConnected).toBe(true);
    expect(tabs()).toEqual([["New template", "true"]]);
  });

  it("has a tab for the draft while its surface is pinned under another", async () => {
    const { shows } = await open({ draws: LATE_DRAFT });
    fireEvent.click(button("Pin"));
    shows(QUESTION);
    fireEvent.click(screen.getByRole("tab", { name: "New template" }));
    expect(button(/^Name and save/)).toHaveProperty("disabled", false);
    expect(radio("Source")).toBeTruthy();
  });

  it("shows what you changed since its session stopped", async () => {
    const { session, drafts } = await open({ draws: LATE_DRAFT });
    act(() => session.claude.close());
    fireEvent.click(radio("Source"));
    writes(LATE_DRAFT.replace("Orders a day", "Orders each day"));
    await waitFor(async () => expect((await drafts.read(LATE_ID)).dsl).toContain("each day"));
    fireEvent.click(radio("Picture"));
    expect(await within(stage()).findByText("Orders each day")).toBeTruthy();
  });

  it("gives you back a source with a mistake that Claude drew over while you were elsewhere", async () => {
    const wrong = LATE_DRAFT.replace("text $data.note", "txt $data.note");
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ draws: LATE_DRAFT, drafts: [{ ...late, dsl: wrong, mine: true }] });
    const { draws } = window as unknown as { draws: (id: string, dsl: string) => void };
    act(() => draws(LATE_ID, LATE_DRAFT));
    fireEvent.click(await screen.findByRole("button", { name: "Put mine back" }));
    fireEvent.click(radio("Source"));
    expect(within(stage()).getByRole("textbox", { name: /^Source of/ }).textContent).toContain("txt $data.note");
  });

  it("goes to the new draft also when the old session can't be renamed", async () => {
    await open({ draws: LATE_DRAFT });
    acts.onRename.mockRejectedValueOnce(new Error("It is gone"));
    fireEvent.click(button("Start over"));
    await waitFor(() =>
      expect(acts.notice).toHaveBeenCalledWith("Couldn't rename the old draft's session: It is gone"),
    );
    expect(acts.onSession).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a draft that is drawn and has no surface on the stage as the Library does, and never runs its code", async () => {
    const code = 'surface "stock" title="Stock" { sandbox "<script>parent.ran = true</script>" label="Stock" }';
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ drafts: [{ ...late, title: "Stock", dsl: code, others: [] }] });
    await waitFor(() => expect(stage().querySelector(".kd-make-blank .kd-surf")).toBeTruthy());
    expect(document.querySelector("iframe, webview")).toBeNull();
  });

  describe("of a template you have", () => {
    const AT = { shelf: "project", folder: FOLDER, file: "late-orders-by-week.kdl" } as const;
    /** The session on a change to the example's first template, which `held` when the change began. */
    async function change(held?: string) {
      const [late] = shopDrafts(NOW);
      const was = held ?? libraryShelves(NOW).sources[AT.file];
      if (!late || was === undefined) throw new Error("The example has no such template");
      return open({ drafts: [{ ...late, of: AT, was }], draws: LATE_DRAFT, tab: "Edit template" });
    }

    it("says which template it changes, has no steps, and saves in its place with its key", async () => {
      const { drafts } = await change();
      expect(stage().textContent).toContain(".moonvane/surfaces/late-orders-by-week.kdl · changed, kept as a draft");
      expect(document.querySelector(".kd-make-steps")).toBeNull();
      expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
      act(() => pressKey("Mod+S", box(), { mac: false }));
      const said = "Saved “Late orders by week”. What it held before is in the system's trash.";
      await waitFor(() => expect(acts.notice).toHaveBeenCalledWith(said));
      expect(await window.moonvane.templates.read(AT)).toBe(LATE_DRAFT);
      expect(await drafts.list()).toEqual([]);
    });

    it("lets go of the change, and leaves the template", async () => {
      const { drafts } = await change();
      const was = await window.moonvane.templates.read(AT);
      fireEvent.click(button("Discard the change"));
      await waitFor(async () => expect(await drafts.list()).toEqual([]));
      expect(acts.notice).toHaveBeenCalledWith(expect.stringContaining("Discarded the change"));
      expect(await window.moonvane.templates.read(AT)).toBe(was);
    });

    it("writes nothing over one that was changed outside, and offers both versions to compare", async () => {
      await change("What it held once");
      const was = await window.moonvane.templates.read(AT);
      fireEvent.click(button(/^Save/));
      expect((await screen.findByRole("status")).textContent).toContain("Changed on disk since you started");
      expect(screen.getByRole("region", { name: "Compare both versions" })).toBeTruthy();
      expect(button("Keep mine")).toBeTruthy();
      expect(button("Keep theirs")).toBeTruthy();
      expect(button("Keep both")).toBeTruthy();
      expect(await window.moonvane.templates.read(AT)).toBe(was);
    });
  });
});
