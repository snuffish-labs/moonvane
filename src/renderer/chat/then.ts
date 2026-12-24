// What you did after a coordinator's turn about a session that waited for you or stopped, which its next wakes say. Pure.

import {
  A_SCREEN,
  ENDED,
  ENDED_ASKING,
  GOT_ANSWER,
  GOT_MESSAGE,
  IS_DONE,
  LEFT_QUEUE,
  PUT_UP,
  RUNS_AGAIN,
  STOPPED,
} from "../../shared/facts.js";
import { clock, clockTime } from "../clock.js";
import { againWords, saidBy } from "./said.js";
import type { Turn } from "./turn.js";
import { queuedIn } from "./turn-steps.js";
import { textOf } from "./UserMessage.js";

/** A fact of a wake that begins with a session's link: the day unless it was that of the wake, the time, and what of whom. */
const FACT = /^(?:(\S+) )?(\d\d:\d\d) \[(?:\\.|[^\\\]])*\]\(session:(\w+)\) (.*)$/;

interface Fact {
  at: number;
  session: string;
  what: string;
}

function factsIn({ user }: Turn): Fact[] {
  const sent = user ? saidBy(user)?.wake?.sent : undefined;
  if (!user || sent === undefined) return [];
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

const begins = ({ what }: Fact, words: readonly string[]) => words.some((w) => what.startsWith(w));
const isAsk = (fact: Fact) => begins(fact, [PUT_UP, ENDED_ASKING]);
const isStop = (fact: Fact) => begins(fact, [STOPPED]);

/**
 * Whether `next` is what came of `ask`: what you did about it, or that the session went on without that, since what you
 * answer or write to it afterwards is about something else.
 */
function settles(next: Fact, ask: Fact): boolean {
  if (next.session !== ask.session) return false;
  const over = [PUT_UP, STOPPED, ENDED, IS_DONE];
  // Only you start it again. A wake from before that was told says what it did next.
  if (isStop(ask)) return begins(next, [RUNS_AGAIN, GOT_MESSAGE, ...over]);
  if (!begins(ask, [PUT_UP])) return begins(next, [GOT_MESSAGE, ...over]);
  // A turn can end while its screen still waits for you, but not while a card does.
  return begins(next, [GOT_ANSWER, ...(begins(ask, [`${PUT_UP} ${A_SCREEN}`]) ? [PUT_UP, STOPPED] : over)]);
}

/**
 * What you did about the first session that still waited for you when `turn` began, as a later wake says it: `You
 * answered at 09:34: Include it` for its card, `You replied at 12:44` for its question in the chat. With none, what you
 * did about the first that had stopped: `You started it again at 13:47`. Undefined until you did, and where the session
 * went on or asked again before.
 */
export function thenYou(turn: Turn, later: readonly Turn[], now: number): string | undefined {
  const told = factsIn(turn);
  const open = told.filter((f, i) => !told.slice(i + 1).some((next) => settles(next, f)));
  // What asked you something comes before what stopped.
  const ask = open.find(isAsk) ?? open.find(isStop);
  if (!ask) return undefined;
  // Most were settled in the next wake, so the rest of the day isn't read for each.
  let next: Fact | undefined;
  for (const t of later) {
    next = factsIn(t).find((f) => settles(f, ask));
    if (next) break;
  }
  if (!next) return undefined;
  if (isStop(ask)) return begins(next, [RUNS_AGAIN]) ? againWords(next, now) : undefined;
  if (begins(next, [GOT_MESSAGE])) return `You replied at ${clockTime(next.at, now)}`;
  if (!begins(next, [GOT_ANSWER])) return undefined;
  return answeredWords(next.at, pickedIn(next.what.slice(`${GOT_ANSWER}: `.length)), now);
}

/**
 * `started at 14:11`, of the one session you started in `turn` where it waited in the queue first, as a later wake says
 * it; undefined until it left the queue. The day only where that isn't the turn's own, which its row has.
 */
export function thenStarted({ rest, info }: Turn, later: readonly Turn[], now: number): string | undefined {
  const link = queuedIn(rest);
  if (link === undefined) return undefined;
  for (const t of later) {
    const left = factsIn(t).find((f) => f.session === link && begins(f, [LEFT_QUEUE]));
    if (!left) continue;
    const sameDay = info?.endedAt !== undefined && clock(left.at, info.endedAt).day === "";
    return `started at ${sameDay ? clock(left.at, now).time : clockTime(left.at, now)}`;
  }
  return undefined;
}
