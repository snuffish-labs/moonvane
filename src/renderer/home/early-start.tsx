// Claude Code starts for the session on New session at your first key there (decision 2711), and the line under the
// buttons says so (boards New-session-starting and New-session-ready).

import type { SlashCommandInfo } from "@moonvane/core/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EarlyAsk, EarlyStart } from "../../shared/early-start.js";
import { Spark } from "../../ui/components/Spark.js";
import { elapsed } from "../window/Starting.js";
import { folderName } from "../window/sessions.js";

export type EarlyStarter = {
  /** Has Claude Code start for this session, or sets what changed on the running one; null ends it. */
  set: (ask: EarlyAsk | null) => void;
  /** Calls `fn` as it starts, is ready or is no more, until the returned function is called. */
  onChange: (fn: (now: EarlyStart | null) => void) => () => void;
};

/** How long it goes on once the box is empty, so that what you write instead finds it ready. */
const EMPTY_MS = 60_000;

/**
 * Has Claude Code start for the session `ask` once `wrote` is called, for as long as something is written and it can
 * start before you send. An empty box keeps the one it has for a minute, in the same folder. Leaving ends it, except
 * while a message is being `sent`: what sends that takes it over.
 * With `toList` the session can't use it: it only starts while the folder's commands aren't known, and ends once they are.
 */
export function useEarlyStart(
  { set, onChange }: EarlyStarter,
  ask: EarlyAsk | null,
  written: boolean,
  toList: boolean,
) {
  const [begun, setBegun] = useState(false);
  const [now, setNow] = useState<EarlyStart | null>(null);
  const [had, setHad] = useState<EarlyAsk | null>(null);
  /** What the last one to list its commands offered: the next one in that folder takes a while to list them again. */
  const [offered, setOffered] = useState<{ cwd: string; commands: SlashCommandInfo[] } | null>(null);
  useEffect(
    () =>
      onChange((next) => {
        setNow(next);
        if (next?.commands) setOffered({ cwd: next.cwd, commands: next.commands });
      }),
    [onChange],
  );
  const listed = toList && offered?.cwd === ask?.cwd;
  // An empty box starts nothing, so what you pick meanwhile waits for the next key.
  const kept = written ? ask : had?.cwd === ask?.cwd ? had : null;
  const wants = begun && !listed ? kept : null;
  const wanted = wants && JSON.stringify(wants);
  if (wanted !== (had && JSON.stringify(had))) setHad(wants);
  if (begun && !written && !wants) setBegun(false);
  const empty = begun && !written;
  const emptied = useRef(false);
  useEffect(() => {
    if (!empty) return;
    emptied.current = true;
    const t = setTimeout(() => setBegun(false), EMPTY_MS);
    return () => clearTimeout(t);
  }, [empty]);
  const asked = useRef<string | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    // Sent before the folder was read: the session starts by itself, and a second start would only slow it.
    if (sending.current) return;
    // The first key after an empty box asks again: the one that ran may have ended, or the folder's settings changed.
    const again = written && emptied.current;
    if (asked.current === wanted && !again) return;
    emptied.current = false;
    asked.current = wanted;
    set(wanted === null ? null : (JSON.parse(wanted) as EarlyAsk));
  }, [wanted, written, set]);
  const end = useCallback(() => {
    if (sending.current || asked.current === null) return;
    asked.current = null;
    set(null);
  }, [set]);
  useEffect(() => end, [end]);
  return {
    now: written && wanted !== null ? now : null,
    offered,
    wrote: () => setBegun(true),
    sent: async (how: () => Promise<void>) => {
      sending.current = true;
      try {
        await how();
      } finally {
        sending.current = false;
        end();
        // When it couldn't be sent, the next key has one start again.
        setBegun(false);
      }
    },
  };
}

/** The line under the buttons; nothing while no Claude Code starts. */
export const EarlyLine = ({ now }: { now: EarlyStart | null }) => now && <Line {...now} />;

function Line({ cwd, since, ready }: EarlyStart) {
  const [at, setAt] = useState(Date.now);
  useEffect(() => {
    if (ready) return;
    const t = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ready]);
  return (
    <p className="kd-home-early" data-ready={ready || undefined}>
      {ready ? <span aria-hidden="true">✓</span> : <Spark size={12} />}
      <span>
        {/* The time stands apart, or a screen reader would say the line again each second. */}
        <span role="status">
          {ready ? `Claude Code is ready in ${folderName(cwd)}` : `Starting Claude Code in ${folderName(cwd)}`}
        </span>
        {!ready && <span aria-hidden="true"> · {elapsed(at - since)}</span>}
      </span>
    </p>
  );
}
