// What MoonVane draws under a coordinator's newest turn while none runs, from what it holds and not from what Claude
// wrote (plan CO4). From the top: what the turn did, a notice, then the actions for what waits, or else the caption.

import type { UIMessage } from "@tanstack/ai";
import type { Waiting } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { saidBy } from "../chat/said.js";
import { clockTime } from "../clock.js";
import { isMac, modKey } from "../keys.js";
import "./under-turn.css";

/** `Last woken 08:58, when #42 ended a turn.`; null for one that never was. */
function wokenWords(messages: readonly UIMessage[], now: number): string | null {
  const wake = messages.map((m) => saidBy(m)?.wake).findLast((w) => w !== undefined);
  return wake ? `Last woken ${clockTime(wake.at, now)}, when ${wake.headline}.` : null;
}

export function UnderTurn(props: {
  /** What of its sessions waits for you in Needs you. */
  waits: readonly Waiting[];
  /** Its conversation, which holds each wake. */
  messages: readonly UIMessage[];
  onNeedsYou: () => void;
}) {
  const { waits, messages, onNeedsYou } = props;
  if (waits.length > 0)
    return (
      <div className="kd-under-actions">
        <Button variant="primary" kbd={modKey(isMac(), "0")} onClick={onNeedsYou}>
          Answer in Needs you
        </Button>
      </div>
    );
  const woken = wokenWords(messages, Date.now());
  return woken && <p className="kd-under-caption">{woken}</p>;
}
