import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { PastDecision, PastSession } from "../../shared/ipc.js";

const now = Date.now();
const DAY = 24 * 60 * 60_000;

/** The V-History board's past sessions, newest first: title, folder, minutes ago and screens shown. */
export const historyPast: PastSession[] = [
  ["Docs screenshots", "/Users/me/Projects/visual-companion", 24, 4],
  ["Catppuccin for tmux", "/Users/me/dotfiles", 70, 0],
  ["Electron spike", "/Users/me/Projects/kladler", 26 * 60, 2],
  ["Account header v1–v2", "/Users/me/work/shop-web", 28 * 60, 6],
  ["Hotkey rebinding", "/Users/me/Projects/visual-companion", 4 * 24 * 60, 0],
  ["CLI handoff", "/Users/me/Projects/kladler", 5 * 24 * 60, 1],
].map(([title, cwd, minutes, screens], i) => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a4${i}`,
  title: String(title),
  cwd: String(cwd),
  lastModified: now - Number(minutes) * 60_000,
  gitBranch: null,
  screens: Number(screens),
  decisions: 0,
  repository: String(cwd),
  place: null,
}));

const RETRIES = `surface "retries" title="How long a failed payment is tried again" slot=stage wait=true {
  recommend "day" confidence=high why="Most declined cards work again within a day." cost="An order can wait for a day"
  options layout=columns {
    option "hour" title="For an hour" pros=["The customer knows soon"] cons=["Loses cards that work tomorrow"]
    option "day" title="For a day" recommended=true pros=["Gets most payments back"] cons=["The order waits as pending"]
  }
}`;
const HEADER = `surface "header" title="Where the account menu goes" slot=stage wait=true {
  recommend "right" confidence=medium why="People look for it there." cost="Less room for the search"
  options layout=columns {
    option "right" title="At the right, with a picture" recommended=true pros=["Where other shops have it"] cons=["Takes room from the search"]
    option "menu" title="In the menu" pros=["The header stays calm"] cons=["Two clicks to your orders"]
  }
}`;

/** Two decisions made in the session Account header, newest first. */
export const pastDecisions: PastDecision[] = [
  {
    id: "retries",
    dsl: RETRIES,
    days: 1,
    picked: "For a day",
    why: "Most declined cards work again within a day.",
    cost: "An order can wait for a day",
    note: "Tell the customer that we try again.",
  },
  {
    id: "header",
    dsl: HEADER,
    days: 2,
    picked: "At the right, with a picture",
    why: "People look for it there.",
    cost: "Less room for the search",
    note: "",
  },
].map(({ id, dsl, days, picked, why, cost, note }) => {
  const { surface } = parseAndValidateSurface(dsl);
  if (!surface) throw new Error(`The surface ${id} doesn't parse`);
  const { title, confidence = null } = extractSurfaceSummary(surface);
  const at = now - days * DAY;
  return {
    ...{ sessionId: historyPast[3]?.sessionId ?? "", id, topic: title, at, note, dsl, surface, data: {} },
    ...{ date: new Date(at).toISOString().slice(0, 10), status: "active", picked: [picked], comments: [] },
    recommendation: { choice: picked, confidence, why, cost },
    options: [],
  };
});
