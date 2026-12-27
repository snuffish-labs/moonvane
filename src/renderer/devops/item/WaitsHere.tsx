// What of an item waits for you, on its page (boards item and item-bug): the build of yours that failed on it, and the
// comment you haven't answered.

import type { Discussion, ExplainedBuild } from "@moonvane/azure-devops/protocol";
import { CircleX } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { useKeys } from "../../bound-keys.js";
import { BuildSays } from "../FailedRow.js";
import { standing, waitsForYou } from "../threads/words.js";
import { ageSince, agoSince } from "../when.js";
import { type Draft, isDrafted } from "./Reply.js";
import { RichText } from "./RichText.js";
import "./waits-here.css";

/** What waits, for the page's headline; null when nothing does. */
export function waitsWords(builds: readonly ExplainedBuild[], thread: Discussion | null): string | null {
  const failed =
    builds.length === 0 ? null : builds.length === 1 ? "its build failed" : `${builds.length} builds failed`;
  const asks = thread && `${thread.with.name} waits for your answer`;
  const says = [failed, asks].filter((s) => s !== null).join(", and ");
  return says && `${says.charAt(0).toUpperCase()}${says.slice(1)}.`;
}

/** The builds that failed on your branches for the item, the last to fail first. S and O are the first one's. */
export function FailedBuilds(props: {
  builds: readonly ExplainedBuild[];
  now: number;
  /** Whether S fixes the first build, rather than going to the session that is open. */
  fixes: boolean;
  onFix: (build: ExplainedBuild) => void;
}) {
  const { builds, now, fixes, onFix } = props;
  return builds.map((build, i) => (
    <div key={`${build.url} ${build.finished}`} className="kd-item-tile kd-item-build">
      <p className="kd-work-branch">
        <CircleX size={14} aria-hidden="true" /> <b>{build.branch} failed</b>
        <span className="kd-item-mono">{ageSince(build.finished, now)}</span>
      </p>
      <BuildSays build={build} keys={{ fix: i === 0 && fixes, log: i === 0 }} onFix={() => onFix(build)} />
    </div>
  ));
}

/** The comment that waits for your answer, over where you write it. */
export function Asked(props: {
  thread: Discussion;
  now: number;
  /** Null when Claude's draft under it has the button. */
  onNotNow: (() => void) | null;
  children: ReactNode;
}) {
  const { thread, now, onNotNow, children } = props;
  const chips = useKeys();
  const comment = thread.comments.find((c) => c.id === thread.comment.id);
  if (!comment) return children;
  return (
    <section className="kd-item-asked" aria-label={standing(thread)}>
      <div className="kd-item-asks">
        <p className="kd-item-said-head">
          <StatusRing state="waiting" size={14} />
          <b>{standing(thread)}</b>
          <span className="kd-item-mono">
            {agoSince(comment.created, now)}
            {comment.edited && ", edited"}
          </span>
        </p>
        <RichText text={comment.text} />
        {onNotNow && (
          <Button variant="secondary" kbd={chips("devops.notNow")} onClick={onNotNow}>
            Not now
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * The comment on the item that waits for you, and whether you write your answer under it. The field stays where you
 * write in it, also when a read says that the comment waits no more, or that a new one does.
 */
export function useAsked(
  thread: Discussion | null,
  draft: Draft | undefined,
  onSetAside: (thread: Discussion) => void,
) {
  const waits = thread && waitsForYou(thread) ? thread : null;
  const [over, setOver] = useState(waits);
  const writing = Boolean(draft?.text) || draft?.claude?.state === "writing";
  if (over !== waits && (!writing || (over && waits))) setOver(waits);
  const asked = waits ?? over;
  const notNow = waits
    ? () => {
        setOver(null);
        onSetAside(waits);
      }
    : null;
  return { waits, asked, answers: over !== null, notNow, drafted: over !== null && isDrafted(draft) };
}
