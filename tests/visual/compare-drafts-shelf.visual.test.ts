import { resolve } from "node:path";
import { extractSurfaceSummary, parseAndValidateSurface, printedData } from "@moonvane/dsl";
import axe from "axe-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { FOLDER, hello, start, waiting } from "../../src/renderer/example/demo-data.js";
import { LATE_ID, shopDrafts } from "../../src/renderer/example/drafts-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import { browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The Drafts shelf and the view for making a template beside their boards, part of `npm run compare`. */
builtWindow(4531);

// The example's surfaces are made for a page, and name its window as they load.
const page = globalThis as { window?: unknown };
page.window ??= {};
const { libraryShelves } = await import("../../src/renderer/example/library-data.js");
delete page.window;

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const now = Date.now();
const [late] = shopDrafts(now);
const data: BridgeData = { ...start, waiting, templates: libraryShelves(now), templateDrafts: shopDrafts(now) };

const MAKING = "making";
const talk = hello(FOLDER, late?.asked ?? "", 12_000, false);
/** The window once the draft's session is open, which is the same talk as in the view. */
const making: BridgeData = {
  ...data,
  sessions: [
    ...data.sessions,
    {
      ...{ id: MAKING, title: "New template", cwd: FOLDER, link: "link-making", state: "running" },
      ...{ startedAt: now, makes: LATE_ID },
    },
  ],
  said: {
    ...data.said,
    [MAKING]: [
      {
        ...talk,
        messages: [
          ...talk.messages,
          {
            ...{ id: "a1", role: "assistant" },
            parts: [
              {
                type: "text",
                content: "Here is the draft, with last week's orders in it. What should the line under the bars say?",
              },
            ],
          },
        ],
      },
    ],
  },
};

const drew = parseAndValidateSurface(late?.dsl ?? "").surface;
if (!drew) throw new Error("The example's draft doesn't parse");
/** What Claude said of the draft in its session, and the surface it drew there. */
const onStage = (id: string) => ({
  ...{ type: "CUSTOM", name: SURFACE_EVENTS.OPEN },
  value: {
    ...{ id, rev: 1, surface: drew, summary: extractSurfaceSummary(drew), data: printedData(late?.dsl ?? "") },
    ...{ asker: { kind: "main" }, openedAt: now },
  },
});
const SAID = [
  "Here is the draft, with last week's orders in it. The template itself keeps no numbers: it asks for a week's orders when it is used.",
  "Try it with another week on the right. Then say what to change, or save it.",
].join("\n\n");
const card = {
  ...{ id: "line", kind: "question" },
  questions: [
    {
      ...{ question: "What should the line under the bars say?", header: "Line", multiSelect: false },
      options: [
        { label: "The day that stands out", description: "" },
        { label: "The week's total", description: "" },
        { label: "Nothing", description: "" },
      ],
    },
  ],
};
const inSession: BridgeData = {
  ...making,
  waiting: [],
  sessions: making.sessions.filter((s) => s.title !== "Refund emails"),
  said: {
    ...making.said,
    [MAKING]: [
      {
        ...talk,
        cards: [card],
        messages: [...talk.messages, { ...{ id: "a1", role: "assistant" }, parts: [{ type: "text", content: SAID }] }],
      },
      { type: "agui", chunk: onStage("late") },
    ],
  },
};
/** The same once you started over: a draft with nothing said in it yet. */
const BLANK = "2a1d3e4f-5b6c-4d7e-8f90-1a2b3c4d5e6f";
const nothing = { asked: "", of: null, untouched: false, folder: null, title: null, drawn: false, problem: null };
const startedOver: BridgeData = {
  ...inSession,
  templateDrafts: [
    { ...nothing, id: BLANK, changed: now, dsl: "", shown: null, others: [], mine: false },
    ...(inSession.templateDrafts ?? []),
  ],
  sessions: inSession.sessions.map((s) => (s.id === MAKING ? { ...s, makes: BLANK } : s)),
  said: { ...inSession.said, [MAKING]: [{ ...talk, messages: [] }] },
};

const DRAFTS = "Meta+Shift+y";
const drafts = ".kd-library-shelves .kd-tab";

writesBesideBoards([
  {
    ...{ board: "LB-drafts", keys: [DRAFTS], data },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.getByText("Wednesday stands out").waitFor();
    },
  },
  {
    ...{ board: "LB-drafts-pictures", keys: [DRAFTS], data },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.keyboard.press("v");
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
  {
    ...{ board: "LB-make-view", keys: [DRAFTS], data: making },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.keyboard.press("Enter");
      await page.getByText("What should the line under the bars say?").waitFor();
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
  {
    ...{ board: "LB-make-session", keys: [], data: inSession },
    open: async (page) => {
      await page.locator(".kd-sidebar").getByText("New template").click();
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
]);

it.each(["dark", "light"] as const)(
  "shows a draft in its session, and one you started over, in %s",
  async (colorScheme) => {
    for (const [name, data] of Object.entries({ inSession, startedOver })) {
      const page = await browser.newPage({ colorScheme, viewport: { width: 1440, height: 900 }, userAgent: MAC });
      await page.addInitScript(installBridge, withEntries(data));
      await page.goto(url);
      await windowReady(page);
      await page.locator(".kd-sidebar").getByText("New template").click();
      const stage = page.getByRole("region", { name: "Surface stage" });
      for (const side of ["Picture", "Steps", "Source", "Asks for"]) {
        await stage.locator(".kd-segment", { hasText: side }).click();
        await page.addScriptTag({ content: axe.source });
        const { violations } = (await page.evaluate("axe.run('.kd-stage')")) as axe.AxeResults;
        expect(violations.map((v) => `${side} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
        await page.screenshot({ path: resolve(out, "build", `LB-${name}-${side.split(" ")[0]}-${colorScheme}.png`) });
      }
      // The Library's key goes to this draft there, and not to the shelves.
      await page.keyboard.press("Meta+Shift+y");
      await page.getByRole("button", { name: /^Finish later/ }).waitFor();
      await page.close();
    }
  },
);

it.each(["dark", "light"] as const)("reads well and has a name for each part, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, viewport: { width: 1440, height: 900 }, userAgent: MAC });
  const reads = async (what: string) => {
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-library')")) as axe.AxeResults;
    expect(violations.map((v) => `${what} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  };
  await page.addInitScript(installBridge, withEntries(making));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press(DRAFTS);
  await page.locator(drafts, { hasText: "Drafts" }).click();
  await page.getByText("Wednesday stands out").last().waitFor();
  await reads("list");
  await page.getByRole("button", { name: "Late orders by week" }).focus();
  await page.keyboard.press("v");
  await reads("pictures");
  await page.getByRole("button", { name: "Open as a view" }).click();
  for (const side of ["Steps", "Source", "What it asks for"]) {
    await page.locator(".kd-segment", { hasText: side }).click();
    await reads(side);
    await page.screenshot({ path: resolve(out, "build", `LB-make-${side.split(" ").at(-1)}-${colorScheme}.png`) });
  }
  await page.getByRole("button", { name: "Finish later" }).click();
  await page.getByRole("button", { name: "New template", exact: true }).click();
  await page.getByText("Nothing is drawn yet").waitFor();
  await reads("new");
  await page.screenshot({ path: resolve(out, "build", `LB-make-new-${colorScheme}.png`) });
  await page.close();
});
