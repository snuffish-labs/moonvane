// The row of the receipt whose step stands open in the small popup at it, from the turn that holds the popup.

import { createContext } from "react";
import type { Row } from "./turn-steps.js";

export interface Peeked {
  /** The key of the row it is open at. */
  key: string | null;
  open: (row: Row, at: Element) => void;
  /** Opens the row's first step among all of the turn's. */
  openAll: (row: Row) => void;
}

export const PeekedContext = createContext<Peeked | null>(null);
