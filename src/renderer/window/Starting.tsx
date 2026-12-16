// A session's starting state (vc's view draws it over its chat and pane until Claude Code is ready): the Spark at
// work, the session's name and folder, and why it failed when it did.

import { useEffect, useRef, useState } from "react";
import type { StartingSlotProps } from "visual-companion/session-view";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { shortPath } from "./sessions.js";

/** "4s", then "1m 4s". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** `retry` starts the session again after a failed start, and rejects with why it couldn't. */
export function Starting({
  name,
  failed,
  context,
  error,
  sessionKey,
  retry,
}: StartingSlotProps & { name: string; retry: () => Promise<void> }) {
  const [since, setSince] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  // The first hello gives the view its thread id; only a later switch to another one is a new start.
  const lastKey = useRef(sessionKey);
  useEffect(() => {
    if (lastKey.current && lastKey.current !== sessionKey) {
      setSince(Date.now());
      setNow(Date.now());
    }
    lastKey.current = sessionKey;
  }, [sessionKey]);
  useEffect(() => {
    if (failed) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [failed]);
  return (
    <div className="kd-starting" data-failed={failed || undefined}>
      <Spark size={24} spinner={failed ? "none" : "twinkle"} />
      <h2 className="kd-starting-name">{name}</h2>
      <span className="kd-starting-where" title={context}>
        {shortPath(context)}
      </span>
      <p className="kd-starting-line">
        {/* Only the status is announced; the seconds would be read out each time they change. */}
        <span className={failed ? "kd-starting-failed" : undefined} aria-live="polite">
          {failed ? "Claude Code didn't start" : "Starting Claude Code and checking your subscription…"}
        </span>
        {!failed && <span className="kd-starting-time">{elapsed(now - since)}</span>}
      </p>
      {failed && error && <p className="kd-starting-error">{error}</p>}
      {failed && retryError && (
        <p className="kd-starting-error" role="alert">
          {retryError}
        </p>
      )}
      {failed && (
        <>
          <p className="kd-starting-note">Fix it, then start the session again.</p>
          <Button
            variant="primary"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              setRetryError(null);
              retry()
                .catch((err: unknown) => setRetryError(err instanceof Error ? err.message : String(err)))
                .finally(() => setRetrying(false));
            }}
          >
            Start again
          </Button>
        </>
      )}
    </div>
  );
}
