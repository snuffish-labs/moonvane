import type { ReactNode } from "react";

interface PaneProps {
  title: string;
  /** Steps and topic count, in mono. */
  meta: string;
  /** Quiet mode buttons. */
  actions: ReactNode;
  /** The contract chip at the right. */
  contract: string;
  children: ReactNode;
}

/** The pane: a toolbar over the stage with vc's dot grid. Square, framed by the surface around it. */
export function Pane({ title, meta, actions, contract, children }: PaneProps) {
  return (
    <section className="kd-pane" aria-label={title}>
      <header className="kd-pane-bar">
        <span className="kd-pane-meta">{meta}</span>
        <h2 className="kd-pane-title">{title}</h2>
        <span className="kd-pane-actions">{actions}</span>
        <span className="kd-pane-contract">{contract}</span>
      </header>
      <div className="kd-pane-stage">{children}</div>
    </section>
  );
}
