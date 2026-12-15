import type { ReactNode } from "react";
import { type RingState, StatusRing } from "./StatusRing.js";

interface CardProps {
  /** The mono header label. */
  label: string;
  ring?: RingState;
  children: ReactNode;
}

export function Card({ label, ring, children }: CardProps) {
  return (
    <section className="kd-card" aria-label={label}>
      <header className="kd-card-label">
        {ring && <StatusRing state={ring} size={14} />}
        {label}
      </header>
      {children}
    </section>
  );
}
