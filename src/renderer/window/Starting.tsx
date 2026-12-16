// A session's starting state (vc's view draws it over its chat and pane until Claude Code is ready): the Spark at
// work, the session's name and folder, and why it failed when it did.

import { useEffect, useState } from "react";
import type { StartingSlotProps } from "visual-companion/session-view";
import { Spark } from "../../ui/components/Spark.js";
import { shortPath } from "./sessions.js";

/** "4s", then "1m 4s". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** Mount it keyed by `sessionKey`, so a new start counts from zero. */
export function Starting({ name, failed, context, error }: StartingSlotProps & { name: string }) {
  const [since] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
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
      <p className="kd-starting-line" aria-live="polite">
        {failed ? (
          <span className="kd-starting-failed">Claude Code didn't start</span>
        ) : (
          <>
            <span>Starting Claude Code and checking your subscription…</span>
            <span className="kd-starting-time">{elapsed(now - since)}</span>
          </>
        )}
      </p>
      {failed && error && <p className="kd-starting-error">{error}</p>}
      {failed && <p className="kd-starting-note">Fix it, then start a new session in this folder.</p>}
    </div>
  );
}
