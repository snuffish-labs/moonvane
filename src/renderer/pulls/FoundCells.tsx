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

/** What a read that isn't done says on hover. */
const SAID: Partial<Record<NonNullable<InboxPull["firstRead"]>["state"], string>> = {
  queued: "In line for Claude to read",
  reading: "Claude is reading it",
};

/** How long a review takes, with bars when there is something to look closer at; else how far Claude's read is. */
export function Read({ pull }: { pull: InboxPull }) {
  const found = foundOf(pull.firstRead);
  if (!found || !pull.firstRead) return null;
  const { state } = pull.firstRead;
  const minutes = minutesOf(pull);
  const { stats } = pull;
  const changed = "error" in stats ? null : `${stats.files} files, +${stats.added} −${stats.removed}`;
  const said = found.title ?? SAID[state] ?? `Claude found: ${found.text}`;
  return (
    <span className="kd-pull-read" title={[said, changed].filter((s) => s !== null).join(". ")}>
      {found.kind && <Bars kind={found.kind} />}
      {found.kind && minutes !== null && <span className="kd-sr-only">{found.text}, </span>}
      {minutes === null ? found.text : `${minutes} min`}
    </span>
  );
}
