import { Button } from "../../ui/components/Button.js";
import type { RingState } from "../../ui/components/StatusRing.js";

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
/** How the session a card's fix went to is going, from its ring: at work, waiting on you, or done (its turn ended). */
function sessionNote(ring: RingState | null): string {
  if (ring === "working") return "working in a session";
  if (ring === "waiting") return "the session waits on you";
  return "done in session";
}

/** A card's main button (Claude's step, or Fix in a session), and how its fix session is going. */
export function CardAction(props: {
  picked: boolean;
  fix: Fix | null;
  main: Act;
  onAct: (act: Act) => void;
  onOpenSession: (id: string) => void;
  ringOf: (session: string) => RingState | null;
}) {
  const { picked, fix, main, onAct, onOpenSession, ringOf } = props;
  return (
    <div className="kd-yours-act">
      {/* One button, as the board draws it: once a fix session runs, it opens that session instead of a second. */}
      <Button
        variant={picked ? "primary" : "secondary"}
        {...(picked ? { kbd: "↵" } : {})}
        disabled={fix?.state === "starting" && (main === "fix" || main === "fixIt")}
        onClick={() => (fix?.state === "started" ? onOpenSession(fix.session) : onAct(main))}
      >
        {ACT_LABEL[main]}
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
