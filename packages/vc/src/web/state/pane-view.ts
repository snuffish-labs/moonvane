/**
 * What the screen pane shows, in one place: an earlier screen, the compare view or the Live pane
 * over the screen (the screen stays mounted underneath), and the strip, sheet and finder.
 * User events come in as `{type: "pane"}` actions; `follow` applies what the server's messages change.
 */
export type PaneState = {
  /** An earlier screen in view (read-only); null for the current one. */
  viewing: string | null;
  /** Two screens in the compare view, older first; null when not comparing. */
  compare: { before: string; after: string } | null;
  /** The Live pane is up (the user's running app). It covers the compare view. */
  live: boolean;
  /** The strip of screens, the sheet it grows into, and the finder. */
  strip: boolean;
  sheet: boolean;
  finder: boolean;
};

export const initialPane: PaneState = {
  viewing: null,
  compare: null,
  live: false,
  strip: false,
  sheet: false,
  finder: false,
};

export type PaneEvent =
  | { type: "view"; id: string | null }
  | { type: "compare"; pair: { before: string; after: string } | null }
  | { type: "live"; open: boolean | "toggle" }
  | { type: "strip"; open: boolean }
  /** The sheet shrinks back to the strip, so opening or closing it this way leaves the strip open. */
  | { type: "sheet"; open: boolean }
  | { type: "close-sheet" }
  | { type: "finder"; open: boolean | "toggle" }
  /** A screen was opened from the strip, sheet or finder: both close. */
  | { type: "opened" };

const flip = (v: boolean, open: boolean | "toggle") => (open === "toggle" ? !v : open);

export function paneReducer(p: PaneState, e: PaneEvent): PaneState {
  switch (e.type) {
    case "view":
      return { ...p, viewing: e.id };
    case "compare":
      return { ...p, compare: e.pair };
    case "live":
      return { ...p, live: flip(p.live, e.open) };
    case "strip":
      return { ...p, strip: e.open };
    case "sheet":
      return { ...p, strip: true, sheet: e.open };
    case "close-sheet":
      return { ...p, sheet: false };
    case "finder":
      return { ...p, finder: flip(p.finder, e.open) };
    case "opened":
      return { ...p, sheet: false, finder: false };
  }
}

/** What the server changed since the last state, as the pane follows it. */
export type ServerChange = {
  /** Claude sent a new current screen (or the user opened an inbox one): it takes the pane back. */
  screenChanged: boolean;
  /** Claude opened an app (open_live): the Live pane comes up. */
  liveRaised: boolean;
  /** A session started: the strip, sheet and finder close. */
  threadChanged: boolean;
};

/** Applies the server's changes in a fixed order: screen, Live, session. */
export function follow(p: PaneState, c: ServerChange): PaneState {
  let n = p;
  if (c.screenChanged) n = { ...n, viewing: null, compare: null, live: false, sheet: false, finder: false };
  if (c.liveRaised) n = { ...n, live: true };
  if (c.threadChanged) n = { ...n, strip: false, sheet: false, finder: false };
  return n;
}

/** Which view is up: Live over Compare over the screen. */
export type PaneShown = "live" | "compare" | "screen" | null;

export function paneShown(p: PaneState, facts: { compare: boolean; screen: boolean }): PaneShown {
  if (p.live) return "live";
  if (p.compare && facts.compare) return "compare";
  return facts.screen ? "screen" : null;
}
