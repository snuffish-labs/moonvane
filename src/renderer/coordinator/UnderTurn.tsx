// What MoonVane draws under a coordinator's newest turn while none runs, from what it holds and not from what Claude
// wrote (plan CO4): the actions for what waits, or else the caption. What the turn decided without you stands over it
// (`Decided.tsx`).

import type { UIMessage } from "@tanstack/ai";
import { Button } from "../../ui/components/Button.js";
import { useAnswerKey, useSingleKey } from "../chat/answer-key.js";
import { saidBy } from "../chat/said.js";
import { clockTime } from "../clock.js";
import { isMac, modKey } from "../keys.js";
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
  useSingleKey(keys, "Enter", one.onReply);
  useSingleKey(keys && one.onRule !== null, "⇧r", () => one.onRule?.());
  return (
    <>
      <Button variant={first ? "primary" : "secondary"} kbd="↵" onClick={one.onReply}>
        Reply to {one.name}
      </Button>
      {one.onRule && (
        <Button variant="secondary" kbd="⇧R" onClick={one.onRule}>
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
  useSingleKey(keys, "r", one.onStart);
  useSingleKey(keys && enter, "Enter", one.onOpen);
  return (
    <>
      <Button variant={first ? "primary" : "secondary"} kbd="R" onClick={one.onStart}>
        Start it again
      </Button>
      <Button variant="secondary" {...(enter ? { kbd: "↵" } : {})} onClick={one.onOpen}>
        Open {one.name}
      </Button>
    </>
  );
}

/** Open Landing, once all its sessions are done and some of that waits to be pushed. */
function ToLanding({ keys, onLanding }: { keys: boolean; onLanding: () => void }) {
  useAnswerKey(keys, isMac(), onLanding);
  return (
    <div className="kd-under-actions">
      <Button variant="primary" kbd={modKey(isMac(), "↵")} onClick={onLanding}>
        Open Landing
      </Button>
    </div>
  );
}

/** What became of the rule you made of a question; null while there is none, and once the question it was for is gone. */
function ruleWords(drafted: boolean, question: AskingOne | undefined): string | null {
  if (drafted) return "A draft rule is waiting in Rules.";
  return question?.onRule === null ? "Saved as a standing rule. It covers the next time, not this one." : null;
}

export function UnderTurn(props: {
  /** A card or screen of its sessions waits for you in Needs you. */
  cards: boolean;
  question: AskingOne | undefined;
  /** A rule you began from a question waits on its Rules page. */
  drafted: boolean;
  /** The session that stopped first; undefined for none. */
  stopped: StoppedOne | undefined;
  /** Its conversation, which holds each wake. */
  messages: readonly UIMessage[];
  /** What the turn decided without you stands over this, and says enough of when. */
  decided: boolean;
  /** The view is the shown one, so R, ↵ and ⌘↵ act on it. */
  keys: boolean;
  onNeedsYou: () => void;
  /** Shows its Landing; undefined while there is nothing to land. */
  onLanding: (() => void) | undefined;
}) {
  const { cards, question, drafted, stopped, messages, decided, keys, onNeedsYou, onLanding } = props;
  const acts = cards || question !== undefined || stopped !== undefined;
  const caption = ruleWords(drafted, question) ?? (acts || decided ? null : wokenWords(messages, Date.now()));
  if (!acts && onLanding) return <ToLanding keys={keys} onLanding={onLanding} />;
  return (
    <>
      {acts && (
        <div className="kd-under-actions">
          {cards && (
            <Button variant="primary" kbd={modKey(isMac(), "0")} onClick={onNeedsYou}>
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
