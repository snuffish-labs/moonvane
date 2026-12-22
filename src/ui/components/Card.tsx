import { type ReactNode, useLayoutEffect, useRef } from "react";
import { type RingState, StatusRing } from "./StatusRing.js";

/** In the chat a card is a band over the message box, not a card of its own. */
export interface Band {
  /** How long it has waited (`5 min`), empty where that isn't known. */
  time: string;
  /** Cards that wait behind this one. */
  more: number;
}

/** The band's first line: that something waits, and at the right what about and how many more. */
export function BandHead({ label, meta, more }: { label: string; meta: string; more: number }) {
  const head = useRef<HTMLElement>(null);
  // A new card or question starts at its top, not where the last one was scrolled to.
  useLayoutEffect(() => {
    const band = head.current?.closest(".kd-band-slot");
    if (band) band.scrollTop = 0;
  }, []);
  return (
    <header ref={head} className="kd-band-head">
      <StatusRing state="waiting" size={14} />
      {label}
      <span className="kd-band-meta">{[meta, more > 0 && `${more} more waiting`].filter(Boolean).join(" · ")}</span>
    </header>
  );
}

interface CardProps {
  /** The mono header label. */
  label: string;
  ring?: RingState;
  band?: Band | undefined;
  children: ReactNode;
}

export function Card({ label, ring, band, children }: CardProps) {
  return (
    <section className="kd-card" aria-label={label}>
      {band ? (
        <>
          <BandHead label="Claude is waiting for you" meta={band.time} more={band.more} />
          <h3 className="kd-band-title">{label}</h3>
        </>
      ) : (
        <header className="kd-card-label">
          {ring && <StatusRing state={ring} size={14} />}
          {label}
        </header>
      )}
      {children}
    </section>
  );
}
