import { type InboxPull, WAITING_FOR_REVIEWER } from "@moonvane/azure-devops/protocol";
import { type MouseEvent, useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { useLate } from "./refused.js";

type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** By then the sync after a write has come. */
const A_SYNC_MS = 60_000;

const isTagged = (pull: InboxPull) => pull.tags.some((tag) => tag.toLowerCase() === WAITING_FOR_REVIEWER.toLowerCase());

/** Whether your pull request has the tag Waiting for Reviewer, and what sets it or takes it off. */
export function useReviewersTurn(pull: InboxPull, setWaiting: (pull: Ref, on: boolean) => Promise<void>) {
  const tagged = isTagged(pull);
  // What you sent stands until the inbox says it too: the sync that has it comes a moment later.
  const [sent, setSent] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const late = useLate();
  useEffect(() => {
    if (sent === null) return;
    if (sent === tagged) return setSent(null);
    // A teammate may have changed it back before that sync, and then the inbox never says what you sent.
    const forget = setTimeout(() => setSent(null), A_SYNC_MS);
    return () => clearTimeout(forget);
  }, [sent, tagged]);

  const on = sent ?? tagged;
  const toggle = () => {
    if (sending) return;
    setSending(true);
    setError(null);
    const { organization, repositoryId, id } = pull;
    setWaiting({ organization, repositoryId, id }, !on)
      .then(
        () => setSent(!on),
        (err: unknown) => {
          late(err);
          setError(errorText(err));
        },
      )
      .finally(() => setSending(false));
  };
  return { on, sending, error, toggle };
}

/** The last step on your own pull request (board F-Author): its button sets the tag, and then the tag stands there. */
export function ReviewersTurn(props: { turn: ReturnType<typeof useReviewersTurn>; kbd: string }) {
  const { on, sending, error, toggle } = props.turn;
  // The commits over it go once Push is pressed, so the second click of a double click there lands here.
  const pressed = (e: MouseEvent) => {
    if (e.detail < 2) toggle();
  };
  return (
    <>
      {/* One button in both states, and never disabled, so it keeps the focus and with it the view's keys. */}
      <div className="kd-yours-turn">
        {on && (
          <span className="kd-pulls-tag" data-tone="success">
            {WAITING_FOR_REVIEWER}
          </span>
        )}
        <Button variant={on ? "quiet" : "secondary"} kbd={props.kbd} aria-busy={sending} onClick={pressed}>
          {on ? "Take off" : `Set ${WAITING_FOR_REVIEWER}`}
        </Button>
      </div>
      {error && (
        <p className="kd-yours-moved" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
