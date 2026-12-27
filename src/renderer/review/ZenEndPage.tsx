// The end of zen mode (plan ZM3, boards ZM-end and ZS-end): every change with what you did there, over what the review does next.

import type { ReactNode } from "react";
import type { EndRow } from "./zen-end.js";
import { type Stop, stopKey } from "./zen-stops.js";

export function ZenEndPage(props: {
  rows: EndRow[];
  /** Only the changes with open threads were read. */
  alone: boolean;
  /** What still waits, or is ready to send. */
  says: string;
  onGo: (stop: Stop) => void;
  /** The review's own buttons. */
  children: ReactNode;
}) {
  const { rows, alone, says, onGo, children } = props;
  const left = rows.filter((r) => !r.isRead).length;
  const which = `${rows.length === 1 ? "change" : "changes"}${alone ? " with open threads" : ""}`;
  const all = rows.length === 1 ? "the one" : `all ${rows.length}`;
  return (
    // Focusable: it takes the focus as it shows, so the review's keys go on from it.
    <section className="kd-zen-end" aria-label="The end of the changes" tabIndex={-1}>
      <header className="kd-zen-chapter">
        <h2>
          {left === 0
            ? `You have read ${all} ${which}`
            : `You have read ${rows.length - left} of ${rows.length} ${which}`}
        </h2>
        <p className="kd-zen-story">{says}</p>
      </header>
      <ul>
        {rows.map(({ stop, lines, says, waits }) => (
          <li key={stopKey(stop)} data-waits={waits || undefined}>
            <span className="kd-zen-end-mark" aria-hidden="true">
              {waits ? "●" : "✓"}
            </span>
            <button type="button" onClick={() => onGo(stop)}>
              <b>{stop.path.slice(stop.path.lastIndexOf("/") + 1)}</b>
              {lines && ` · ${lines}`}
            </button>
            <span className="kd-zen-end-says">{says}</span>
          </li>
        ))}
      </ul>
      <p className="kd-zen-next">{children}</p>
    </section>
  );
}
