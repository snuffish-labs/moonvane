// How a session's start shows. While Claude Code starts, a line over the message box, where you can write already. Over the
// whole view, once it failed or while no process starts it: the session's name and folder, and each check of the start.

import type { ProviderId } from "@moonvane/core/protocol";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { Spark } from "../../ui/components/Spark.js";
import { errorText } from "../error-text.js";
import { ChatMark } from "../help/ChatMark.js";
import { providerName } from "../parts/provider-badge.js";
import type { StartingSlotProps } from "../session/types.js";
import { shortPath } from "./sessions.js";

/** "4s", then "1m 4s". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

type Check = { done: boolean; doing: string; did: string };

const runtimeName = (provider?: ProviderId): string =>
  provider === undefined || provider === "claude" ? "Claude Code" : providerName(provider);

/** The start's checks in order, each with what it says while it runs and once it passed. */
function startChecks({
  connected,
  projectSettings,
  ready,
  provider,
}: Pick<StartingSlotProps, "connected" | "projectSettings" | "ready"> & {
  provider?: ProviderId | undefined;
}): Check[] {
  const isClaude = provider === undefined || provider === "claude";
  const who = runtimeName(provider);
  return [
    { done: connected, doing: "Starting the session", did: "Session started" },
    {
      done: projectSettings !== null,
      doing: "Checking this folder's project settings",
      did: projectSettings ? "Loaded this folder's project settings" : "Using your user settings only",
    },
    {
      done: ready,
      doing: isClaude ? "Starting Claude Code and checking your subscription" : `Starting ${who}`,
      did: isClaude ? "Claude Code runs on your subscription" : `${who} is ready`,
    },
    { done: ready, doing: "Ready for your messages", did: "Ready for your messages" },
  ];
}

/** Seconds since the start, counted while `counting`; a new `sessionKey` after the first is a new start. */
function useElapsed(sessionKey: string, counting: boolean): string {
  const [since, setSince] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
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
    if (!counting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [counting]);
  return elapsed(now - since);
}

/** The start in one line over the message box (board `CT-starting`). */
export function StartingLine({
  sessionKey,
  provider,
}: Pick<StartingSlotProps, "sessionKey"> & { provider?: ProviderId | undefined }) {
  const time = useElapsed(sessionKey, true);
  return (
    <p className="kd-starting-line">
      <Spark size={12} />
      <span role="status">Starting {runtimeName(provider)}. Your message goes when it is ready.</span>
      <span className="kd-starting-time">{time}</span>
    </p>
  );
}

/** `retry` starts the session again after a failed start, and rejects with why it couldn't. */
export function Starting(
  props: Omit<StartingSlotProps, "covers"> & {
    name: string;
    provider?: ProviderId | undefined;
    retry: () => Promise<void>;
  },
) {
  const { name, failed, ready, context, error, sessionKey, provider, retry } = props;
  const counting = !failed && !ready;
  const time = useElapsed(sessionKey, counting);
  const checks = startChecks(props);
  const current = checks.findIndex((c) => !c.done);
  const failedText = `${runtimeName(provider)} didn't start`;
  const stateOf = (c: Check, i: number): CheckState =>
    c.done ? "done" : i !== current ? "todo" : failed ? "bad" : "now";
  return (
    <div className="kd-starting" data-failed={failed || undefined}>
      {failed ? <EmptyPicture scene="back" /> : <Spark size={24} spinner={counting ? "working" : "none"} />}
      <h2 className="kd-starting-name">
        <span>{name}</span>
        <ChatMark part="chat.starting" />
      </h2>
      <span className="kd-starting-where" title={context}>
        {shortPath(context)}
      </span>
      <ul className="kd-starting-checks" aria-label="Start checks">
        {checks.map((c, i) => (
          <CheckRow key={c.doing} check={c} state={stateOf(c, i)} time={time} failedText={failedText} />
        ))}
      </ul>
      {/* Announced once per change of step, never each second. */}
      <span className="kd-sr-only" aria-live="polite">
        {current === -1 ? "Ready" : failed ? failedText : checks[current]?.doing}
      </span>
      {failed && <Failed error={error} retry={retry} />}
    </div>
  );
}

type CheckState = "done" | "now" | "todo" | "bad";

function CheckRow({
  check,
  state,
  time,
  failedText,
}: {
  check: Check;
  state: CheckState;
  time: string;
  failedText: string;
}) {
  return (
    <li data-state={state}>
      <span className="kd-starting-mark" aria-hidden="true">
        {state === "done" && "✓"}
        {state === "bad" && "✕"}
        {state === "now" && <Spark size={12} />}
      </span>
      <span className="kd-starting-check">
        {state === "done" ? check.did : state === "bad" ? failedText : check.doing}
      </span>
      {state === "now" && <span className="kd-starting-time">{time}</span>}
    </li>
  );
}

/** Why the start failed, and Start again. */
function Failed({ error, retry }: { error: string | null; retry: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  return (
    <>
      {error && <p className="kd-starting-error">{error}</p>}
      {retryError && (
        <p className="kd-starting-error" role="alert">
          {retryError}
        </p>
      )}
      <p className="kd-starting-note">Fix it, then start the session again.</p>
      <Button
        variant="primary"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          setRetryError(null);
          retry()
            .catch((err: unknown) => setRetryError(errorText(err)))
            .finally(() => setRetrying(false));
        }}
      >
        Start again
      </Button>
    </>
  );
}
