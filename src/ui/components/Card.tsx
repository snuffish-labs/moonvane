import { type ReactNode, useLayoutEffect, useRef } from "react";
import { type RingState, StatusRing } from "./StatusRing.js";

/** In the chat a card is a band over the message box, not a card of its own. */
export interface Band {
  /** How long it has waited (`5 min`), empty where that isn't known. */
  time: string;
  /** Cards that wait behind this one. */
  more: number;
  /** What it is about, where the band stands over something else. */
  about?: string;
  /** Who waits for you, when it isn't Claude itself: a coordinator says so. */
  who?: string;
  /** Stands after the words of its first line. */
  help?: ReactNode;
}

/** The band's first line: what it is, and at the right what about and how many more wait. */
export function BandHead(props: {
  ring: RingState;
  label: string;
  meta: string;
  more: number;
  /** `meta` counts down, which a screen reader isn't told of each second. */
  counts?: boolean;
  help?: ReactNode;
  action?: ReactNode;
}) {
  const { ring, label, meta, more, counts = false } = props;
  const head = useRef<HTMLElement>(null);
  // A new card or question starts at its top, not where the last one was scrolled to.
  useLayoutEffect(() => {
    const band = head.current?.closest(".kd-band-slot");
    if (band) band.scrollTop = 0;
  }, []);
  return (
    <header ref={head} className="kd-band-head">
      <StatusRing state={ring} size={14} />
      {label}
      {props.help}
      <span className="kd-band-meta" {...(counts && { "aria-live": "off" })}>
        {[meta, more > 0 && `${more} more waiting`].filter(Boolean).join(" · ")}
      </span>
      {props.action}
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
          <BandHead
            ring="waiting"
            label={`${band.who ?? "Claude"} is waiting for you`}
            meta={[band.about, band.time].filter(Boolean).join(" · ")}
            more={band.more}
            help={band.help}
          />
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
