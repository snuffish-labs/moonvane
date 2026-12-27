// What the host refused of what you sent, said again once the review that said so has closed.

import type { Inbox, InboxPull, PostOutcome } from "@moonvane/azure-devops/protocol";
import { useEffect, useRef } from "react";
import { errorText } from "../error-text.js";
import { useGone } from "../use-gone.js";
import { numberOf } from "./host.js";
import { keyOf } from "./next.js";
import type { YoursActions } from "./YourPull.js";

type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** When the inbox was read that has the pull request; null when it doesn't have it. */
const readWith = (inbox: Inbox, key: string) =>
  inbox.state === "synced" && inbox.pulls.some((p) => keyOf(p) === key) ? inbox.at : null;

/** How the window says a refusal, by the error or the outcome that the box you sent from got. */
const saying = new WeakMap<object, () => void>();

/**
 * For a box you send from: call the result with each refusal. When the box is gone by then, since you went to another
 * view or opened another box, the window says it.
 */
export function useLate() {
  const gone = useGone();
  return (refusal: unknown) => {
    if (gone.current && refusal instanceof Object) saying.get(refusal)?.();
  };
}

/**
 * A refusal shows where you sent from, and is lost when the pull request leaves the inbox under it: a sign-in as
 * someone else in a terminal refuses a post, and a second later the inbox starts anew. `say` then says it once more.
 * Returns the calls that send, made to keep why they were refused.
 */
export function useRefused(inbox: Inbox, say: (why: string) => void) {
  const now = useRef({ inbox, say });
  now.current = { inbox, say };
  // By pull request, with when the inbox was read then.
  const refused = useRef(new Map<string, { why: string; at: string }>());
  useEffect(() => {
    for (const [key, { why, at }] of refused.current) {
      const read = readWith(inbox, key);
      if (read === at) continue;
      refused.current.delete(key);
      // A later read that still has it left the reason where it was.
      if (read === null) now.current.say(why);
    }
  }, [inbox]);
  const keep = (what: string, pull: Ref, error: string, refusal: unknown) => {
    const key = keyOf(pull);
    const why = `${what} ${numberOf(pull)}: ${error}`;
    const at = readWith(now.current.inbox, key);
    if (at === null) return now.current.say(why);
    refused.current.set(key, { why, at });
    if (!(refusal instanceof Object)) return;
    saying.set(refusal, () => {
      refused.current.delete(key);
      now.current.say(why);
    });
  };
  const sending =
    <Rest extends unknown[], Sent>(what: string, send: (pull: Ref, ...rest: Rest) => Promise<Sent>) =>
    (pull: Ref, ...rest: Rest): Promise<Sent> => {
      refused.current.delete(keyOf(pull));
      return send(pull, ...rest).catch((err: unknown) => {
        keep(what, pull, errorText(err), err);
        throw err;
      });
    };
  return {
    post<Rest extends unknown[]>(send: (pull: Ref, ...rest: Rest) => Promise<PostOutcome>) {
      const what = "Your review of";
      const post = sending(what, send);
      return async (pull: Ref, ...rest: Rest) => {
        const outcome = await post(pull, ...rest);
        // Refused on the way: some of it may have gone out.
        if (outcome.error !== null) keep(what, pull, outcome.error, outcome);
        return outcome;
      };
    },
    yours: (actions: YoursActions): YoursActions => ({
      ...actions,
      reply: sending("Your reply on", actions.reply),
      push: sending("Your push to", actions.push),
      askReReview: sending("Your ask for a new look at", actions.askReReview),
    }),
  };
}
