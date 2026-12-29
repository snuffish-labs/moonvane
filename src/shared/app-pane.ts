// The running app beside a session (plan LD): its servers and its page, as main tells the window of them.

import type { AppSize } from "@moonvane/core/protocol";

/** The size the page is laid out in; null to follow its place. */
export type AppScreen = { width: number; height: number } | null;

/** The sizes the pane offers, and Claude can ask for. */
export const APP_SCREENS = {
  fit: null,
  phone: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1440, height: 900 },
} as const satisfies Record<AppSize, AppScreen>;

/** A server of a session's app, as the window shows it. */
export interface AppServer {
  name: string;
  /** What Start runs, in words; null for a server that you start yourself. */
  command: string | null;
  /** Where its page is, such as `http://localhost:3000`. */
  address: string;
  /** `starting`: it runs, and nothing answers at its address yet. */
  state: "off" | "starting" | "running" | "ended";
  /** How it ended by itself. */
  why: string | null;
}

/** A session's servers: those its file names, and any that still run though the file no longer does. */
export interface AppServers {
  list: AppServer[];
  /** What is wrong in the file, which then names none; null while it can be read. */
  wrong: string | null;
}

/** Where the pane's page is, as its address line and buttons need it. */
export interface AppPage {
  /** Its whole address. */
  url: string;
  loading: boolean;
  /** Whether Back leads somewhere. */
  back: boolean;
  /** Why the page isn't there; null while it is. */
  failed: string | null;
  /** An address outside this computer that the page wanted to go to. The pane opens none. */
  refused: string | null;
  /** Drawn smaller when it doesn't fit its place. */
  screen: AppScreen;
  /** Who opened it. */
  by: "you" | "claude";
  /** What Claude does with it right now, such as `clicks Save`. */
  act: string | null;
  /** How many errors its console has had since it was loaded. */
  errors: number;
}

/** A page as it opens. */
export const NEW_PAGE: AppPage = {
  ...{ url: "", loading: false, back: false, failed: null, refused: null },
  ...{ screen: null, by: "you", act: null, errors: 0 },
};

/** Where the page shows in the window, in the window's own pixels. */
export interface AppPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}
