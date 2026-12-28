// Whether to load your pull request's settings, asked on its page: its session waits for that before it does anything.

import type { TrustCard } from "@moonvane/core/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardView } from "../chat/Cards.js";
import type { WatchWaits } from "../chat/ChatColumn.js";
import { Fresh, useWaited } from "../chat/WaitingBand.js";
import type { SessionClient } from "../session/session-client.js";

export function TrustBand({ card, claude, watch }: { card: TrustCard; claude: SessionClient; watch: WatchWaits }) {
  const [since, setSince] = useState<number>();
  // Answered in Needs you, where you can still undo it.
  const [held, setHeld] = useState(false);
  useEffect(
    () =>
      watch((sinces, holds) => {
        setSince(sinces.get(card.id));
        setHeld(holds.has(card.id));
      }),
    [watch, card.id],
  );
  const time = useWaited(since);
  const box = useRef<HTMLDivElement>(null);
  // Answered from here, the page has the focus again, and its keys with it.
  useLayoutEffect(() => {
    const band = box.current;
    const page = band?.closest<HTMLElement>(".kd-yours");
    return () => {
      if (band?.contains(document.activeElement)) page?.focus();
    };
  }, []);
  return (
    <div ref={box} className="kd-band-slot">
      {/* It comes when the session gets to it, and moves the page down under your pointer. */}
      <Fresh>
        <div className="kd-band">
          <CardView
            card={card}
            band={{ time, more: 0 }}
            answer={(id, answer) => claude.send({ type: "answer", id, answer })}
            onHandOff={() => undefined}
            keys={!held}
            held={held}
          />
        </div>
      </Fresh>
    </div>
  );
}
