// An app of the computer's that Claude uses in a session (plan CU), as main tells the window of it.

import type { OtherApp } from "@moonvane/core/protocol";

/** A part of a picture, each side as a share of the picture's own. */
export interface PicturePart {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Something in the app's window as its accessibility service tells of it. */
export interface ReadPart {
  role: string;
  name: string;
  value?: string;
  /** Its value is longer than is told. */
  more?: true;
  /** It holds something that can't be told from a password. */
  untold?: true;
  enabled: boolean;
}

/** An app's window in words, as Claude read it. */
export interface AppRead {
  title: string;
  parts: ReadPart[];
  /** There was more than is told. */
  cut: boolean;
}

/** The app that Claude used last in a session. */
export interface OtherAppShown {
  app: OtherApp;
  /** Its window as last seen, a `data:` address; null until it has been. */
  picture: string | null;
  /** On Linux, which gives no pictures of windows: what it held as last read. */
  read?: AppRead;
  /** On Linux: a live picture of the window, which the user shares; null while they don't. */
  live?: string | null;
  /** What Claude does right now, such as `clicks %`. */
  act: string | null;
  /** Where in the picture it does that. */
  at: PicturePart | null;
  /** Which part of `read` it does that to. */
  on?: number | null;
  /** Claude's turn uses it, so Stop and the stop key end that. */
  using: boolean;
}
