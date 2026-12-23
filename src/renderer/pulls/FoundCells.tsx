// Claude's first read in the pull request list (plan PL4, boards PL-list and PL-reading).

import type { InboxPull, Remark } from "@moonvane/azure-devops/protocol";
import { foundOf, minutesOf } from "./found.js";

/** Three bars, as a signal: all of them for a likely bug, two for a question, outlines when Claude couldn't read it. */
export function Bars({ kind }: { kind?: Remark["kind"] }) {
  return (
    <svg className="kd-pull-bars" data-kind={kind} width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
      <rect x="0.75" y="8" width="2.6" height="3.4" rx="0.8" />
      <rect x="4.75" y="4.75" width="2.6" height="6.65" rx="0.8" />
      <rect x="8.75" y="1.5" width="2.6" height="9.9" rx="0.8" />
    </svg>
  );
}

/** The bar's shortest and longest, and what makes 330 changed lines the longest. */
const BAR = { min: 6, max: 40, perRoot: 2.2 };

/** How long a review takes over a bar for how much changed; nothing before Claude has read it. */
export function ToRead({ pull }: { pull: InboxPull }) {
  const minutes = minutesOf(pull);
  if (minutes === null) return null;
  const { stats } = pull;
  const lines = "error" in stats ? null : stats.added + stats.removed;
  const width = Math.min(BAR.max, Math.max(BAR.min, Math.sqrt(lines ?? 0) * BAR.perRoot));
  const changed = "error" in stats ? undefined : `${stats.files} files, +${stats.added} −${stats.removed}`;
  return (
    <span className="kd-pull-to-read" title={changed}>
      {minutes} min
      {lines !== null && <span className="kd-pull-size" style={{ width }} />}
    </span>
  );
}

export function Found({ read }: { read: InboxPull["firstRead"] }) {
  const found = foundOf(read);
  if (!found) return null;
  return (
    <span className="kd-pull-found" data-kind={found.kind ?? undefined} title={found.title}>
      {found.kind && <Bars kind={found.kind} />}
      {found.text}
    </span>
  );
}
