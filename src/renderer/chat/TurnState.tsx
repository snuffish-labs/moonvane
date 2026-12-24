import type { ReactNode, Ref } from "react";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";

/** How a turn stands, in words: `Waiting for you`, `2 min, with a question`. */
export interface TurnWords {
  ring: RingState;
  title: string;
  detail: ReactNode;
}

/** Under your words while Claude waits for you, and once the turn is over. */
export function TurnState({ ring, title, detail, line }: TurnWords & { line?: Ref<HTMLDivElement> }) {
  return (
    <div ref={line} className="kd-turn-state">
      <StatusRing state={ring} size={16} />
      <span className="kd-turn-state-text">
        <strong>{title}</strong>
        <span className="kd-turn-time">{detail}</span>
      </span>
    </div>
  );
}
