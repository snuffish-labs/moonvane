import type { ExplainedBuild, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import { type MouseEvent, useState } from "react";
import { buildId } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { keyOf } from "./next.js";

/**
 * What a card's main button does: fix in a session, fix it (the same session, asked for just a one-line change), or
 * open the reply box to answer or to push back.
 */
export type Act = "fix" | "fixIt" | "reply" | "pushBack";
const ACT_LABEL: Record<Act, string> = {
  fix: "Fix in a session",
  fixIt: "Fix it",
  reply: "Reply",
  pushBack: "Push back",
};

/** A card's fix (YP3): on its way to the session, asked for in it, or why it couldn't be. */
export type Fix = { state: "starting" } | { state: "started"; session: string } | { state: "failed"; error: string };
// Kept while the page lives, by pull request and card, so going back to the inbox and opening the PR again keeps them.
const fixes = new Map<string, Fix>();
const fixKey = (pull: InboxPull, card: PullThread | ExplainedBuild) =>
  `${keyOf(pull)}/${"comments" in card ? card.id : buildId(card)}`;

/** How the fix of each card is going. `startFix` sends one, which resolves with the session it went to. */
export function useFixes(pull: InboxPull, ringOf: (session: string) => RingState | null) {
  const [, setChanged] = useState(0);
  // A session that is gone took its fixes with it: the card can be sent to the next one.
  const fixOf = (card: PullThread | ExplainedBuild) => {
    const kept = fixes.get(fixKey(pull, card)) ?? null;
    return kept?.state === "started" && ringOf(kept.session) === null ? null : kept;
  };
  const startFix = (card: PullThread | ExplainedBuild, send: () => Promise<string>) => {
    if (fixOf(card)?.state === "starting") return;
    const set = (fix: Fix) => {
      fixes.set(fixKey(pull, card), fix);
      setChanged((n) => n + 1);
    };
    set({ state: "starting" });
    send().then(
      (session) => set({ state: "started", session }),
      (err: unknown) => set({ state: "failed", error: errorText(err) }),
    );
  };
  return { fixOf, startFix };
}

/** How the session a card's fix went to is going, from its ring: at work, waiting on you, or done (its turn ended). */
function sessionNote(ring: RingState | null): string {
  if (ring === "working") return "working in a session";
  if (ring === "waiting") return "the session waits on you";
  return "done in session";
}

/** Whether a click is on the card itself: one in its right-click menu reaches the card too, and picks nothing. */
export const onCard = (e: MouseEvent<HTMLElement>) => e.currentTarget.contains(e.target as Node);

type Main = {
  picked: boolean;
  fix: Fix | null;
  /** Its session asks on this page, and starts on the fix once you answer. */
  asks: boolean;
  main: Act;
  onAct: (act: Act) => void;
  onOpenSession: (id: string) => void;
};

/** What a card's main button says and does, also in its right-click menu; null while its session waits for your answer. */
export function mainOf({ picked, fix, asks, main, onAct, onOpenSession }: Main) {
  if (asks && fix?.state === "started") return null;
  return {
    label: ACT_LABEL[main],
    ...(picked && { keys: "↵" }),
    disabled: fix?.state === "starting" && (main === "fix" || main === "fixIt"),
    // One button, as the board draws it: once a fix session runs, it opens that session instead of a second.
    onSelect: () => (fix?.state === "started" ? onOpenSession(fix.session) : onAct(main)),
  };
}

/** A card's main button (Claude's step, or Fix in a session), and how its fix session is going. */
export function CardAction(props: Main & { ringOf: (session: string) => RingState | null }) {
  const { picked, fix, ringOf } = props;
  const main = mainOf(props);
  if (!main)
    return (
      <div className="kd-yours-act">
        <span className="kd-pulls-tag">waits for your answer</span>
      </div>
    );
  return (
    <div className="kd-yours-act">
      <Button
        variant={picked ? "primary" : "secondary"}
        {...(picked ? { kbd: "↵" } : {})}
        disabled={main.disabled}
        onClick={main.onSelect}
      >
        {main.label}
      </Button>
      {fix?.state === "starting" && <span className="kd-yours-note">Checking out the branch…</span>}
      {fix?.state === "started" && <span className="kd-yours-note">{sessionNote(ringOf(fix.session))}</span>}
      {fix?.state === "failed" && (
        <span className="kd-yours-note" role="alert">
          Couldn't start the fix: {fix.error}
        </span>
      )}
    </div>
  );
}
