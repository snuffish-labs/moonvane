// "Open Needs you" on a feature's page: the real view where the feature is. It goes there and presses nothing.

import type { Scope } from "../history/place.js";
import type { Place as Where } from "../home/WhereMenu.js";
import { SECTION_NAMES } from "../settings/section-names.js";
import { chatOf, type Go, type Route, type To } from "../window/route.js";
import type { SessionEntry } from "../window/Window.js";
import type { Place } from "./features/feature.js";

/** What the window lends the Tour to go to a view. */
export type PlaceActs = {
  go: Go;
  sessions: readonly SessionEntry[];
  /** The sessions you had in front of you, the last first. */
  visited: readonly string[];
  /** Picks where home's message goes; what is written there stays. */
  setWhere: (where: Where) => void;
  setOverlay: (overlay: "palette" | "shortcuts") => void;
};

const HOME = { name: "New session", to: { view: "home" } } as const;

/** History under one of its filters. An open one starts over with it. */
const historyAt =
  (scope: Scope) =>
  ({ history }: Route): To => ({ view: "history", scope, query: "", picked: null, asked: history.asked + 1 });

/** Every place but a session's and a section of Settings: its name, and how to get there. */
const PLACES: Record<
  Exclude<Place, "session" | "review" | `settings:${string}`>,
  { name: string; to?: To | ((from: Route) => To); where?: Where; overlay?: "palette" | "shortcuts" }
> = {
  "needs-you": { name: "Needs you", to: { view: "needs-you" } },
  home: HOME,
  "home:coordinate": { name: "New session on Coordinate", to: HOME.to, where: "coordinate" },
  "home:cloud": { name: "New session on Run in cloud", to: HOME.to, where: "cloud" },
  pulls: { name: "Pull requests", to: { view: "pulls" } },
  devops: { name: "My work", to: { view: "devops", tab: "work", open: [] } },
  "devops:sprint": { name: "Sprint", to: { view: "devops", tab: "sprint", open: [] } },
  "devops:threads": { name: "Threads", to: { view: "devops", tab: "threads", open: [] } },
  "devops:all": { name: "All items", to: { view: "devops", tab: "all", open: [] } },
  history: { name: "History", to: { view: "history" } },
  "history:decisions": { name: "Decisions", to: historyAt("decisions") },
  "history:plans": { name: "Plans", to: historyAt("plans") },
  palette: { name: "the palette", overlay: "palette" },
  shortcuts: { name: "the shortcuts sheet", overlay: "shortcuts" },
};

/** The last session you had in front of you that has a message box and a Review tab, else the first in the sidebar. */
function yourSession({ sessions, visited }: PlaceActs): SessionEntry | undefined {
  const plain = sessions.filter((s) => !s.pull && !s.coordinator && !s.queued);
  return visited.flatMap((id) => plain.find((s) => s.id === id) ?? [])[0] ?? plain[0];
}

/** What a feature's button says after "Open", and what it does. Without a session of yours, it opens New session. */
export function placeAt(place: Place, acts: PlaceActs, onBack: () => void): { name: string; open: () => void } {
  if (place.startsWith("settings:")) {
    const section = place.slice("settings:".length) as keyof typeof SECTION_NAMES;
    const open = () => acts.go({ view: "settings", section, query: "" });
    return { name: `Settings › ${SECTION_NAMES[section]}`, open };
  }
  if (place === "session" || place === "review") {
    const session = yourSession(acts);
    if (!session) return { name: HOME.name, open: () => acts.go(HOME.to) };
    if (place === "session") return { name: session.name, open: () => acts.go(chatOf(session.id)) };
    return { name: "Review", open: () => acts.go({ view: "session", id: session.id, over: "review" }) };
  }
  const { name, to, where, overlay } = PLACES[place as keyof typeof PLACES];
  return {
    name,
    open: () => {
      if (where) acts.setWhere(where);
      if (to) acts.go(to);
      else onBack();
      if (overlay) acts.setOverlay(overlay);
    },
  };
}
