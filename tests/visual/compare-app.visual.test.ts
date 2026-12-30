import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type ExampleApp, shop } from "../../src/renderer/example/app-data.js";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { calculator, calculatorInWords, calculatorShared } from "../../src/renderer/example/calculator-data.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import { type AppPage, type AppServer, NEW_PAGE } from "../../src/shared/app-pane.js";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";

/** The running app beside a session, beside its boards, part of `npm run compare`. */
builtWindow(4514);

const now = Date.now();
const surface = parseAndValidateSurface(`surface "receipt" title="Receipt, before and after" slot=stage {
  text "The lines add up to 279.90."
}`).surface;
if (!surface) throw new Error("The boards' surface doesn't parse");
const receipt = {
  type: "chunk",
  chunk: {
    ...{ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, timestamp: now },
    value: {
      ...{ id: "receipt", rev: 1, surface, summary: extractSurfaceSummary(surface), data: {} },
      ...{ asker: { kind: "main" }, openedAt: now },
    },
  },
};
const sessions: SessionInfo[] = [
  { title: "Cart total rounding", cwd: "/Users/me/work/shop-web" },
  { title: "Search filters", cwd: "/Users/me/work/shop-web" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - 3_600_000 }));

const data = (app: ExampleApp, surfaces = false): BridgeData => ({
  ...{ past: [], sessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  ...{ app, said: { "1": [cartHello(now, false), ...(surfaces ? [receipt] : [])] } },
});

const web: AppServer = {
  ...{ name: "web", command: "npm run dev -- --port 5173", address: "http://localhost:5173" },
  ...{ state: "running", why: null },
};
const api: AppServer = {
  ...{ name: "api", command: "npm run api", address: "http://localhost:4000" },
  ...{ state: "running", why: null },
};
const page: AppPage = { ...NEW_PAGE, url: "http://localhost:5173/refund/10482", back: true };
const STARTS =
  "> shop-web@0.4.0 dev\n> vite --port 5173\n\n  VITE v8.0.3  ready in 412 ms\n  Reading the orders at http://localhost:4000";
const ENDED = "> shop-web@0.4.0 api\n> node api/server.js\n\nError: Cannot find module 'pg'\n    at api/server.js:3:12";

/** Opens the app by its key, then waits for these words in it. */
const shows =
  (words: string, then?: Board["open"]): Board["open"] =>
  async (p) => {
    await p.getByRole("textbox", { name: "Message Claude" }).waitFor();
    await p.keyboard.press("Meta+Shift+l");
    await p.getByRole("region", { name: "App", exact: true }).getByText(words).first().waitFor();
    await then?.(p);
  };
const board = (name: string, app: Partial<ExampleApp>, open: Board["open"], surfaces = false): Board => ({
  ...{ board: name, keys: ["Meta+1"], open },
  data: data(shop(app), surfaces),
});

writesBesideBoards([
  board("AP-page", { servers: [web, api], page }, shows("Runs on localhost:5173"), true),
  board(
    "AP-claude",
    { servers: [web, api], page: { ...page, by: "claude", act: "clicks Refund 228.97", errors: 1 } },
    // The page Claude opened comes forward by itself.
    (p) => p.getByRole("region", { name: "App", exact: true }).getByText("clicks Refund 228.97").waitFor(),
  ),
  board(
    "AP-phone",
    { servers: [web, api], page },
    shows("Runs on localhost:5173", async (p) => {
      await p.getByRole("button", { name: "Screen size: Fit" }).click();
      await p.getByRole("menuitemradio", { name: /^Phone/ }).click();
      await p.getByRole("button", { name: "Screen size: Phone" }).waitFor();
    }),
  ),
  board(
    "AP-servers",
    {
      servers: [
        { ...web, state: "starting" },
        { ...api, state: "off" },
      ],
      output: STARTS,
    },
    shows("Reading the orders"),
  ),
  board(
    "AP-ended",
    { servers: [web, { ...api, state: "ended", why: "It ended with exit code 1." }], output: ENDED },
    shows("Cannot find module"),
  ),
  board(
    "AP-failed",
    { servers: [{ ...web, state: "off" }], page: { ...page, failed: "Nothing answers there." } },
    shows("Start web"),
  ),
  {
    ...{ board: "CU-app", keys: ["Meta+1"], data: { ...data(shop()), otherApp: calculator } },
    open: (p) => p.getByRole("region", { name: "Calculator", exact: true }).getByText("clicks %").waitFor(),
  },
  {
    ...{ board: "CU-read", keys: ["Meta+1"], data: { ...data(shop()), otherApp: calculatorInWords } },
    open: (p) => p.getByRole("region", { name: "Calculator", exact: true }).getByText("clicks %").waitFor(),
  },
  {
    ...{ board: "CU-shared", keys: ["Meta+1"], data: { ...data(shop()), otherApp: calculatorShared } },
    open: async (p) => {
      const pane = p.getByRole("region", { name: "Calculator", exact: true });
      await pane.getByText("clicks %").waitFor();
      await pane.getByRole("img", { name: "The window of Calculator" }).waitFor();
    },
  },
  {
    ...{ board: "CU-app-done", keys: ["Meta+1"] },
    data: { ...data(shop()), otherApp: { ...calculator, act: null, at: null, using: false } },
    open: (p) => p.getByRole("region", { name: "Calculator", exact: true }).getByText("no longer uses").waitFor(),
  },
  board(
    "AP-button",
    { servers: [] },
    async (p) => {
      await p.getByRole("navigation", { name: "Where you are" }).getByRole("button", { name: "App" }).waitFor();
      await p.getByText("Receipt, before and after").first().waitFor();
    },
    true,
  ),
  board("AP-none", { servers: [] }, async (p) => {
    await p.getByRole("textbox", { name: "Message Claude" }).waitFor();
    await p.getByRole("navigation", { name: "Where you are" }).getByRole("button", { name: "App" }).click();
    await p.getByRole("region", { name: "App", exact: true }).getByText("Claude can find out").waitFor();
  }),
]);
