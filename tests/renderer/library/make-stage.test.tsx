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
  ...{ id: BLANK, asked: "", of: null, folder: null, title: null, drawn: false, problem: null, changed: NOW },
  ...{ dsl: "", shown: null, others: [] },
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

/** The session that makes the draft `makes`, with the surface `draws` on its stage and a message box for its chat. */
async function open(given: { makes?: string; drafts?: Drafts; draws?: string; title?: string } = {}) {
  const { makes = LATE_ID, drafts = shopDrafts(NOW), draws, title = "New template" } = given;
  installBridge({ ...nothing, templates: libraryShelves(NOW), templateDrafts: drafts });
  const { templates, templateDrafts } = window.moonvane;
  const session = running();
  let rev = 0;
  /** Claude opens `source` as a surface. */
  const shows = (source: string) => {
    const { surface } = parseAndValidateSurface(source);
    if (!surface) throw new Error("The test's surface has an error");
    rev += 1;
    const what = { id: surface.id, rev, surface, summary: extractSurfaceSummary(surface), data: printedData(source) };
    session.say({
      ...{ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, timestamp: rev },
      value: { ...what, asker: { kind: "main" }, openedAt: rev },
    });
  };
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
  const view = renderInApp(ui(makes), { settings: withCodeDrawings(true), templates });
  if (draws) shows(draws);
  await screen.findByRole("tab", { name: "New template" });
  return { drafts: templateDrafts, session, shows, send, goesOn: () => view.rerender(ui(undefined)) };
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
    shows('surface "which" title="Which weeks" { text "Pick one" }');
    expect(tabs()).toEqual([
      ["New template", "false"],
      ["Which weeks", "true"],
    ]);
    fireEvent.click(screen.getByRole("tab", { name: "New template" }));
    expect(within(stage()).getByText("A new draft")).toBeTruthy();
  });

  it("shows a draft that is drawn and has no surface on the stage as the Library does, and never runs its code", async () => {
    const code = 'surface "stock" title="Stock" { sandbox "<script>parent.ran = true</script>" label="Stock" }';
    const [late] = shopDrafts(NOW);
    if (!late) throw new Error("The example has no drafts");
    await open({ drafts: [{ ...late, title: "Stock", dsl: code, others: [] }] });
    await waitFor(() => expect(stage().querySelector(".kd-make-blank .kd-surf")).toBeTruthy());
    expect(document.querySelector("iframe, webview")).toBeNull();
  });
});
