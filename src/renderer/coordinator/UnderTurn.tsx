// What MoonVane draws under a coordinator's newest turn while none runs, from what it holds and not from what Claude
// wrote (plan CO4): the actions for what waits, or else the caption. What the turn decided without you stands over it
// (`Decided.tsx`).

import type { UIMessage } from "@tanstack/ai";
import type { Waiting } from "../../shared/cards.js";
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

/** Start it again and Open, for a session no coordinator can start; `first` where nothing else is to do first. */
function StoppedActions({ one, first, keys }: { one: StoppedOne; first: boolean; keys: boolean }) {
  useSingleKey(keys, "r", one.onStart);
  useSingleKey(keys, "Enter", one.onOpen);
  return (
    <>
      <Button variant={first ? "primary" : "secondary"} kbd="R" onClick={one.onStart}>
        Start it again
      </Button>
      <Button variant="secondary" kbd="↵" onClick={one.onOpen}>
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

export function UnderTurn(props: {
  /** What of its sessions waits for you in Needs you. */
  waits: readonly Waiting[];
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
  const { waits, stopped, messages, decided, keys, onNeedsYou, onLanding } = props;
  if (waits.length > 0 || stopped)
    return (
      <div className="kd-under-actions">
        {waits.length > 0 && (
          <Button variant="primary" kbd={modKey(isMac(), "0")} onClick={onNeedsYou}>
            Answer in Needs you
          </Button>
        )}
        {stopped && <StoppedActions one={stopped} first={waits.length === 0} keys={keys} />}
      </div>
    );
  if (onLanding) return <ToLanding keys={keys} onLanding={onLanding} />;
  const woken = decided ? null : wokenWords(messages, Date.now());
  return woken && <p className="kd-under-caption">{woken}</p>;
}
