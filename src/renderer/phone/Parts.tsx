// What more than one of the phone's pages has.

import { Markdown } from "@tanstack/markdown/react";
import { type AnchorHTMLAttributes, memo, type ReactNode, useEffect, useState } from "react";
import type { PhoneRow } from "../../shared/phone.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { REPLY } from "../chat/markdown-profiles.js";
import { clock } from "../clock.js";

/** What a page is shown with: when MoonVane last sent it, and that it no longer does. */
export type Heard = { computer: string; heardAt: number; lost: boolean };

/** The time now, which the page's times are of; as it was when the computer was last heard from. */
export function useNow({ heardAt, lost }: Heard, everyMs: number): number {
  const [now, setNow] = useState(heardAt);
  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(tick);
  }, [everyMs]);
  return lost ? heardAt : Math.max(now, heardAt);
}

/** Board PH-lost: over what the page showed when the computer was last heard from. */
export function Lost({ computer, heardAt }: Heard) {
  const { time, day } = clock(heardAt, Date.now());
  return (
    <p className="kp-lost" role="status">
      <b>
        Can't reach {computer} since {day ? `${time} ${day}` : time}.
      </b>{" "}
      It may be asleep, or Tailscale is off on this phone. This is what it said then.
    </p>
  );
}

/** The way back, and whose page it is: `name`, a session's as the page's heading. */
export function Top({ ring, name, onBack }: { ring: PhoneRow["ring"]; name: ReactNode; onBack: () => void }) {
  return (
    <header className="kp-top">
      <button type="button" className="kp-link" onClick={onBack}>
        ‹ Needs you
      </button>
      <span className="kp-who">
        <StatusRing state={ring} size={14} />
        {name}
      </span>
    </header>
  );
}

export const Problem = ({ children }: { children: ReactNode }) => (
  <p className="kp-problem" role="alert">
    {children}
  </p>
);

/** On the Home Screen a link would otherwise take the page's place, with no way back. */
const Outside = ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
  <a {...props} target="_blank" rel="noreferrer">
    {children}
  </a>
);
const components = { a: Outside };

/** Claude's words. */
export const Said = memo(function Said({ text }: { text: string }) {
  return (
    <div className="kp-said">
      <Markdown {...REPLY} components={components}>
        {text}
      </Markdown>
    </div>
  );
});
