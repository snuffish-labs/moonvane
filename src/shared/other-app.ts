// An app of the computer's that Claude uses in a session (plan CU), as main tells the window of it.

import type { OtherApp } from "@moonvane/core/protocol";

/** A part of a picture, each side as a share of the picture's own. */
export interface PicturePart {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The app that Claude used last in a session. */
export interface OtherAppShown {
  app: OtherApp;
  /** Its window as last seen, a `data:` address; null until it has been. */
  picture: string | null;
  /** What Claude does right now, such as `clicks %`. */
  act: string | null;
  /** Where in the picture it does that. */
  at: PicturePart | null;
  /** Claude's turn uses it, so Stop and the stop key end that. */
  using: boolean;
}
