// An ask that left Needs you, open beside the list (board NY-earlier), over the way to its session.

import type { AskAround } from "@moonvane/core/protocol";
import { type RefObject, Suspense } from "react";
import type { PastAsk } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { lazyView } from "../lazy-view.js";

export const PastView = lazyView(async () => (await import("./PastView.js")).PastView);

const KIND: Record<PastAsk["kind"], string> = {
  question: "Question",
  approval: "Approve",
  trust: "Trust",
  compact: "Compact",
  proposal: "Proposal",
  surface: "Surface",
  screen: "Surface",
};

/** What it was and in which session, in caps over it and as its menu's name. */
export const pastTitle = ({ kind, sessionName }: PastAsk) => `${KIND[kind]} · ${sessionName}`;

/** Why an ask without a session can't be opened. */
export const UNOPENED = "Its session ended before it had a conversation to open";

/** Reads what was said around an ask in Claude Code's session `session`. */
export type ReadAround = (session: string, since: number, at: number) => Promise<AskAround>;

/**
 * An earlier ask beside the list, over the bar with the way to its session, or why there is none. Give it a key of its
 * own, so that one never shows what was said around another.
 */
export function PastBeside(props: {
  ask: PastAsk;
  /** What the view gives the focus and scrolls to the top. */
  reading: RefObject<HTMLElement | null>;
  now: number;
  read: ReadAround;
  /** Opens its session; null for one that can't be opened. */
  onOpen: (() => void) | null;
}) {
  const { ask, reading, now, read, onOpen } = props;
  const title = pastTitle(ask);
  return (
    <>
      <ContextMenu
        className="kd-needs-menu"
        top={{ kind: "none", label: title }}
        groups={[[{ label: "Open session", keys: "↵", disabled: !onOpen, onSelect: () => onOpen?.() }]]}
      >
        <section
          ref={reading}
          className="kd-needs-open"
          aria-label={title}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a long entry scrolls by the keys only while it has the focus.
          tabIndex={0}
          data-view-focus
        >
          <Suspense fallback={null}>
            <PastView {...{ ask, now, read }} />
          </Suspense>
        </section>
      </ContextMenu>
      <footer className="kd-needs-foot">
        {onOpen ? (
          <span className="kd-needs-answers">
            <Button variant="primary" kbd="↵" onClick={onOpen}>
              Open session
            </Button>
          </span>
        ) : (
          <span className="kd-needs-where">{UNOPENED}.</span>
        )}
      </footer>
    </>
  );
}
