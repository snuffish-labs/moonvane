// The dialog that asks before a merge (decision 0061; board *Merge asks first*), for either host, and before a draft is
// marked ready (decision 2915): what stands behind it, the choices it is given, and the only button that sends it.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Check } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { SplitButton, type Ways } from "../../ui/components/SplitButton.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { useGone } from "../use-gone.js";
import { lateDetail, named } from "./detail.js";
import { lateWords, pushedLate } from "./next.js";
import "./merge-dialog.css";

/** A pull request of yours that is ready to merge: what the dialog says of it, and its commit. */
export type MergePull = Pick<
  InboxPull,
  | "organization"
  | "repositoryId"
  | "id"
  | "title"
  | "repository"
  | "source"
  | "target"
  | "conflicts"
  | "me"
  | "reviewers"
  | "checks"
  | "about"
  | "merging"
  | "fork"
  | "late"
> & { head: string };

export type Frame = {
  pull: MergePull;
  now: number;
  onClose: () => void;
  /** Opens what someone pushed since the approval, in place of the dialog. */
  onSeePush: () => void;
  /** Why it failed, when the dialog was gone by then: the window can show another view meanwhile. */
  onLate: (why: string) => void;
};

/** How a merge went that the host took: done, still at it, or in GitHub's merge queue. */
export type Merged = "merged" | "merging" | "queued";

export const listed = (names: string[]) => new Intl.ListFormat("en").format(names);

/**
 * Mounted while open. It keeps the pull request as it was when it opened: a push that arrives meanwhile is one you
 * haven't seen, so the merge is asked for at the commit before it, and refused.
 */
export function MergeFrame<T extends string>(
  props: Omit<Frame, "pull"> & {
    pull: Omit<MergePull, "head">;
    title: string;
    /** The button's words, or the ways it can merge; and what it says while it waits. */
    action: string | Ways<T>;
    busyAction: string;
    /** What the merge changes. */
    changes: string;
    /** What to say when the host is still at it, which only a merge can be. */
    stillMerging?: string;
    send: () => Promise<Merged | undefined>;
    /** What else stands behind it, a line each. */
    lines?: ReactNode;
    /** The choices, which can't change while it is `busy`. */
    children?: (busy: boolean) => ReactNode;
  },
) {
  const { title, action, now, onClose, onSeePush, onLate } = props;
  const kbd = modKey(isMac(), "↵");
  const [pull] = useState(props.pull);
  const [sent, setSent] = useState<"no" | "waiting" | "merging">("no");
  const [error, setError] = useState<string | null>(null);
  // What the host said before it stopped a merge may be why it did: a conflict can come while this is open.
  const [clean, setClean] = useState(pull.conflicts === false);
  const busy = sent === "waiting";
  // Merge takes the focus with it when it is disabled or goes; the keys must keep acting in the dialog.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent !== "no") body.current?.focus();
  }, [sent]);
  const gone = useGone();

  const send = () => {
    if (sent !== "no") return;
    setSent("waiting");
    setError(null);
    props.send().then(
      (state) => {
        if (state === "merging") setSent("merging");
        else onClose();
      },
      (err: unknown) => {
        if (gone.current) return onLate(errorText(err));
        setSent("no");
        setClean(false);
        setError(errorText(err));
      },
    );
  };
  const late = pushedLate(pull);
  // The list behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    // In the menu of the ways to merge a letter finds one of them.
    const inMenu = e.target instanceof Element && e.target.closest('[role="menu"]') !== null;
    if (late && sent === "no" && !inMenu && isKey(e.nativeEvent, "pulls.seePush")) {
      e.preventDefault();
      onSeePush();
      return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      // Held down on a way in the menu, it picks that way and closes the menu, and its repeats come here.
      if (!e.repeat) send();
    }
  };

  const approvers = pull.reviewers.filter((r) => r.vote > 0);
  const approved = approvers.map((r) => r.name);
  // Your own vote isn't one the push came after, and a team ("[shop]\\Backend") votes through its members.
  const before = approvers.filter((r) => r.id !== pull.me && !r.name.startsWith("["));
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-merge" aria-label={title} onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          <p className="kd-merge-title">{pull.title}</p>
          {sent === "merging" ? (
            <p className="kd-sheet-note" role="status">
              {props.stillMerging}
            </p>
          ) : (
            <>
              {late && (
                <PushedSince
                  what={lateWords(late, named(before, "") || undefined)}
                  more={lateDetail(late, now)}
                  busy={busy}
                  onSee={onSeePush}
                />
              )}
              <ul className="kd-merge-lines">
                {approved.length > 0 && (
                  <li>
                    <StatusRing state="done" size={14} />
                    {listed(approved)} approved
                  </li>
                )}
                {"build" in pull.checks && pull.checks.build === "passed" && (
                  <li>
                    <Check size={14} aria-hidden="true" />
                    Build passed
                  </li>
                )}
                {clean && (
                  <li>
                    <Check size={14} aria-hidden="true" />
                    Merges cleanly with {pull.target} in {pull.repository}
                  </li>
                )}
                {props.lines}
              </ul>
              {props.children?.(busy)}
              <p className="kd-sheet-note">{props.changes}</p>
              {error && (
                <p className="kd-sheet-note kd-sheet-error" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
        {sent !== "merging" && (
          <footer className="kd-sheet-actions">
            <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
              Not now
            </Button>
            {typeof action === "string" ? (
              <Button variant="primary" kbd={kbd} disabled={busy} onClick={send}>
                {busy ? props.busyAction : action}
              </Button>
            ) : (
              <SplitButton ways={action} kbd={kbd} busy={busy ? props.busyAction : null} onPress={send} />
            )}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What someone else pushed after the approval, first, since it changes what the approval says (board PL-merge-pushed). */
function PushedSince(props: { what: string; more: string | null; busy: boolean; onSee: () => void }) {
  const chips = useKeys();
  return (
    <div className="kd-merge-pushed">
      <p>
        <b>{props.what}.</b>
        {props.more && <span>{props.more}</span>}
      </p>
      <Button variant="secondary" kbd={chips("pulls.seePush")} disabled={props.busy} onClick={props.onSee}>
        See the push
      </Button>
    </div>
  );
}

export function Choice(props: { on: boolean; set: (on: boolean) => void; busy: boolean; children: ReactNode }) {
  const { on, set, busy, children } = props;
  return (
    <label className="kd-merge-choice">
      <input type="checkbox" checked={on} disabled={busy} onChange={(e) => set(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
