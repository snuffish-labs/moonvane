// What you did after a coordinator's turn about a session that waited for you, which its next wakes say. Pure.

import { ENDED_ASKING, GOT_ANSWER, GOT_MESSAGE, PUT_UP } from "../../shared/facts.js";
import { clockTime } from "../clock.js";
import { saidBy } from "./said.js";
import type { Turn } from "./turn.js";
import { textOf } from "./UserMessage.js";

/** A fact of a wake that begins with a session's link: the day unless it was that of the wake, the time, and what of whom. */
const FACT = /^(?:(\S+) )?(\d\d:\d\d) \[(?:\\.|[^\\\]])*\]\(session:(\w+)\) (.*)$/;

interface Fact {
  at: number;
  session: string;
  what: string;
}

function factsIn({ user, info }: Turn): Fact[] {
  const wake = user && saidBy(user)?.wake;
  if (!wake) return [];
  const sent = new Date(info?.startedAt ?? wake.at);
  return textOf(user)
    .split("\n")
    .flatMap((line) => {
      const [, day, time = "", session, what] = FACT.exec(line) ?? [];
      if (session === undefined || what === undefined) return [];
      const at = day === undefined ? new Date(sent) : new Date(`${day}T00:00`);
      at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
      return [{ at: at.getTime(), session, what }];
    });
}

/** `Include it` of `“Should the end date be included?” “Include it”`, and `allowed` as it is. */
function pickedIn(answer: string): string {
  const picks = [...answer.matchAll(/“[^”]*” “([^”]*)”/g)].map(([, pick]) => pick);
  return picks.length > 0 ? picks.join(", ") : answer.replace(/[“”]/g, "");
}

/** `You answered at 09:34: Include it`, of a card or of a coordinator's own question. */
export const answeredWords = (at: number, answer: string, now: number): string =>
  `You answered at ${clockTime(at, now)}: ${answer}`;

/**
 * What you did about the first session that waited for you when `turn` began, as a later wake says it: `You answered at
 * 09:34: Include it` for its card, `You replied at 12:44` for its question in the chat. Undefined until you did, and
 * where it asked again before.
 */
export function thenYou(turn: Turn, later: readonly Turn[], now: number): string | undefined {
  const isAsk = ({ what }: Fact) => what.startsWith(PUT_UP) || what.startsWith(ENDED_ASKING);
  const ask = factsIn(turn).find(isAsk);
  if (!ask) return undefined;
  const [card, done] = ask.what.startsWith(PUT_UP) ? [true, GOT_ANSWER] : [false, GOT_MESSAGE];
  const isNext = (f: Fact) => f.session === ask.session && (f.what.startsWith(done) || isAsk(f));
  // Most were settled in the next wake, so the rest of the day isn't read for each.
  let next: Fact | undefined;
  for (const t of later) {
    next = factsIn(t).find(isNext);
    if (next) break;
  }
  if (!next || isAsk(next)) return undefined;
  if (!card) return `You replied at ${clockTime(next.at, now)}`;
  return answeredWords(next.at, pickedIn(next.what.slice(`${GOT_ANSWER}: `.length)), now);
}
