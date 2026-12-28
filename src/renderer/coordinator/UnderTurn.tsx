// What MoonVane draws under a coordinator's newest turn while none runs, from what it holds and not from what Claude
// wrote (plan CO4): the actions for what waits, or else the caption. What the turn decided without you stands over it
// (`Decided.tsx`).

import type { UIMessage } from "@tanstack/ai";
import { Button } from "../../ui/components/Button.js";
import { useAnswerKey, useShortcut, useSingleKey } from "../answer-key.js";
import { useKeys } from "../bound-keys.js";
import { saidBy } from "../chat/said.js";
import { clockTime } from "../clock.js";
import { isMac, modKey } from "../keys.js";
import type { LimitNotice } from "./limit-words.js";
import type { NextOut } from "./overview-words.js";
import "./under-turn.css";

/** `Last woken 08:58, when #42 ended a turn.`; null for one that never was. */
function wokenWords(messages: readonly UIMessage[], now: number): string | null {
  const wake = messages.map((m) => saidBy(m)?.wake).findLast((w) => w !== undefined);
  return wake ? `Last woken ${clockTime(wake.at, now)}, when ${wake.headline}.` : null;
}

/** A session of the coordinator's that stopped, by its short name. */
type StoppedOne = { name: string; onStart: () => void; onOpen: () => void };

/** The session that has waited longest with a question in its chat, by its short name; `onRule` is null once you saved one. */
type AskingOne = { name: string; onReply: () => void; onRule: (() => void) | null };

/** Reply to it yourself, and make what it asks a rule for the next time. */
function QuestionActions({ one, first, keys }: { one: AskingOne; first: boolean; keys: boolean }) {
  const chips = useKeys();
  useSingleKey(keys, "Enter", one.onReply);
  useShortcut(keys && one.onRule !== null, "coordinator.makeRule", () => one.onRule?.());
  return (
    <>
      <Button variant={first ? "primary" : "secondary"} kbd="↵" onClick={one.onReply}>
        Reply to {one.name}
      </Button>
      {one.onRule && (
        <Button variant="secondary" kbd={chips("coordinator.makeRule")} onClick={one.onRule}>
          Make it a rule
        </Button>
      )}
    </>
  );
}

/**
 * Start it again and Open, for a session no coordinator can start; `first` where nothing else is to do first, and `↵`
 * opens it unless that replies to a question.
 */
function StoppedActions(props: { one: StoppedOne; first: boolean; keys: boolean; enter: boolean }) {
  const { one, first, keys, enter } = props;
  const chips = useKeys();
  useShortcut(keys, "session.restart", one.onStart);
  useSingleKey(keys && enter, "Enter", one.onOpen);
  return (
    <>
      <Button variant={first ? "primary" : "secondary"} kbd={chips("session.restart")} onClick={one.onStart}>
        Start it again
      </Button>
      <Button variant="secondary" {...(enter ? { kbd: "↵" } : {})} onClick={one.onOpen}>
        Open {one.name}
      </Button>
    </>
  );
}

/** Where what its sessions did goes on, once all of them are done: Landing, or Pull requests when nothing is left there. */
function Next({
  next,
  keys,
  onLanding,
  onPulls,
}: { next: NextOut; keys: boolean } & Record<"onLanding" | "onPulls", () => void>) {
  const chips = useKeys();
  const toLanding = next.on === "landing";
  // The window has a key of its own for Pull requests.
  useAnswerKey(keys && toLanding, isMac(), onLanding);
  return (
    <>
      {next.says && <p className="kd-under-next">{next.says}</p>}
      <div className="kd-under-actions">
        {toLanding ? (
          <Button variant="primary" kbd={modKey(isMac(), "↵")} onClick={onLanding}>
            Open Landing
          </Button>
        ) : (
          <Button variant="primary" kbd={chips("window.pulls")} onClick={onPulls}>
            Go to Pull requests
          </Button>
        )}
      </div>
    </>
  );
}

/** What became of the rule you made of a question; null while there is none, and once the question it was for is gone. */
function ruleWords(drafted: boolean, question: AskingOne | undefined): string | null {
  if (drafted) return "A draft rule is waiting in Rules.";
  return question?.onRule === null ? "Saved as a standing rule. It covers the next time, not this one." : null;
}

/** What the 5-hour window holds back, with Raise for today where that helps (board CO-limit), or that you raised it. */
function Limit({ notice, keys, onRaise }: { notice: LimitNotice; keys: boolean; onRaise: () => void }) {
  const chips = useKeys();
  useShortcut(keys && notice.raise, "coordinator.raiseShare", onRaise);
  return (
    <div className="kd-under-notice" role="status">
      <p>
        <strong>{notice.title}</strong> {notice.text}
      </p>
      {notice.raise && (
        <Button variant="secondary" kbd={chips("coordinator.raiseShare")} onClick={onRaise}>
          Raise for today
        </Button>
      )}
    </div>
  );
}

export function UnderTurn(props: {
  /** A card or screen of its sessions waits for you in Needs you. */
  cards: boolean;
  question: AskingOne | undefined;
  /** A rule you began from a question waits on its Rules page. */
  drafted: boolean;
  /** The session that stopped first; undefined for none. */
  stopped: StoppedOne | undefined;
  /** What the 5-hour window does to its sessions; null for nothing. */
  limit: LimitNotice | null;
  /** Its conversation, which holds each wake. */
  messages: readonly UIMessage[];
  /** What the turn decided without you stands over this, and says enough of when. */
  decided: boolean;
  /** The view is the shown one, so R, ↵ and ⌘↵ act on it. */
  keys: boolean;
  onNeedsYou: () => void;
  /** Lets new sessions start past the share of the 5-hour window, for today. */
  onRaise: () => void;
  /** What is next once all its sessions are done; null for nothing, or while one isn't. */
  next: NextOut | null;
  /** Shows its Landing. */
  onLanding: () => void;
  onPulls: () => void;
}) {
  const { cards, question, drafted, stopped, limit, messages, decided, keys, onNeedsYou, onRaise } = props;
  const { next, onLanding, onPulls } = props;
  const chips = useKeys();
  const acts = cards || question !== undefined || stopped !== undefined;
  const caption = ruleWords(drafted, question) ?? (acts || decided || limit ? null : wokenWords(messages, Date.now()));
  if (!acts && next) return <Next {...{ next, keys, onLanding, onPulls }} />;
  return (
    <>
      {limit && <Limit notice={limit} keys={keys} onRaise={onRaise} />}
      {acts && (
        <div className="kd-under-actions">
          {cards && (
            <Button variant="primary" kbd={chips("window.needsYou")} onClick={onNeedsYou}>
              Answer in Needs you
            </Button>
          )}
          {question && <QuestionActions one={question} first={!cards} keys={keys} />}
          {stopped && <StoppedActions one={stopped} first={!cards && !question} keys={keys} enter={!question} />}
        </div>
      )}
      {caption && <p className="kd-under-caption">{caption}</p>}
    </>
  );
}
