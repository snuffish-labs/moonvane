// A note under the change zen mode shows (plan ZM2, board ZM-change): whose it is and its line at the left, and its words.

import type { ReactNode } from "react";
import { linesOf, type Spot } from "./comments.js";

/** Which lines a note is on: "Line 41", or "Lines 41–44". */
export const lineWords = (at: Pick<Spot, "line" | "end">) =>
  `${at.end === undefined ? "Line" : "Lines"} ${linesOf(at)}`;

export function Said({ who, at, children }: { who?: ReactNode; at: ReactNode; children: ReactNode }) {
  return (
    <div className="kd-zen-said-row">
      <p className="kd-zen-said-at">
        {who}
        {at}
      </p>
      <div className="kd-zen-said-what">{children}</div>
    </div>
  );
}
