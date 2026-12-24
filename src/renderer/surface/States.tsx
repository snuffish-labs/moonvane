// What stands in a surface where its content isn't: still coming, not there, or wrong.

import type { Diagnostic } from "@moonvane/dsl";
import type { ReactNode } from "react";
import { Icon } from "./Icon.js";

/** The surface before its first element arrives. Its shapes stand still: waiting never animates. */
export function Loading() {
  return (
    <div className="kd-surf-loading">
      <div role="status">Claude is drawing this</div>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </div>
  );
}

/** Says that a list, table or chart has nothing to show: a tile of its own, or a line in the tile it is in. */
export function Empty({
  icon,
  children,
  ...attrs
}: { icon: string; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <div className="kd-surf-empty" {...attrs}>
      <Icon name={icon} />
      <span>{children}</span>
    </div>
  );
}

/** Says what went wrong, then why, and offers `action` beside it when something can be done. */
export function Problem({
  title,
  children,
  action,
  ...attrs
}: { title: string; children: ReactNode; action?: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <div className="kd-surf-diag" role="alert" {...attrs}>
      <Icon name="triangle-alert" />
      <div>
        <strong>{title}</strong> {children}
      </div>
      {action}
    </div>
  );
}

/** What is wrong in a surface's DSL, a line each. */
export function Diagnostics({ title, of }: { title: string; of: readonly Diagnostic[] }) {
  return (
    <Problem title={title}>
      {of.map((d) => (
        <div key={`${d.code}:${d.line}:${d.col}:${d.message}`}>
          {d.line}:{d.col} — {d.message}
        </div>
      ))}
    </Problem>
  );
}
