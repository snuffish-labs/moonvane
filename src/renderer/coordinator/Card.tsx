import type { ReactNode } from "react";

/** A card of a coordinator's overview or pages: its title, what to know of it beside that, and a list. */
export function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="kd-surf-card" aria-label={title}>
      <header className="kd-surf-card-head">
        <strong>{title}</strong>
        {note && <span className="kd-surf-muted">{note}</span>}
      </header>
      <div className="kd-surf-card-body">
        <div className="kd-surf-list">{children}</div>
      </div>
    </section>
  );
}
