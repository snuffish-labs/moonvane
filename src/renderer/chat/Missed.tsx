import { Button } from "../../ui/components/Button.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { Sliding } from "./WaitingBand.js";

/** What ended or waits under the older turns you are reading. */
export interface News {
  ring: RingState;
  /** `Done 10:19`, `Waiting for you`. */
  what: string;
  /** What came of it, or what it waits for. */
  detail: string;
}

/** Over the message box while you read older turns: what the newest one came to, and the way there. */
export function Missed({ news, onJump }: { news: News | null; onJump: () => void }) {
  return (
    // Always there, so a screen reader hears what comes.
    <div className="kd-missed-slot" aria-live="polite">
      {news && (
        <Sliding>
          <div className="kd-missed" data-state={news.ring}>
            <StatusRing state={news.ring} size={16} />
            <p>
              <strong>{news.what}</strong> {news.detail}
            </p>
            <Button variant="secondary" onClick={onJump}>
              Jump to latest
            </Button>
          </div>
        </Sliding>
      )}
    </div>
  );
}
