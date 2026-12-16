// The Phase done card in a plan session's chat (plan M4 HO2c, board I · 1 A phase ends): the phase the plan file now
// ticks, Klådler's own checks of it, and the way on: Write the handoff (⌘↵), Keep going here, or Compact instead.

import { useEffect, useRef, useState } from "react";
import type { PhaseDone } from "../../phase-checks.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { ageOf } from "../window/sessions.js";

/** "612k": tokens in thousands, as the strip's meter writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** Each check as a line: whether it passed, and what Klådler found. A check that couldn't run has no line. */
function checksOf(done: PhaseDone, now: number): { ok: boolean; text: string }[] {
  const { tests, pull } = done;
  const age = tests && Number.isFinite(tests.at) ? ageOf(Math.max(0, now - tests.at)) : null;
  const when = age === null ? "" : age === "now" ? " just now" : ` ${age} ago`;
  const lines = [
    { ok: done.ticked, text: `The plan ticks phase ${done.phase}` },
    tests === null
      ? { ok: false, text: "No test run in this session" }
      : {
          ok: tests.passed,
          text: `Tests ${tests.passed ? "passed" : "failed"}${when}${tests.count === null ? "" : ` · ${tests.count}`}`,
        },
    done.uncommitted === 0
      ? { ok: true, text: "Nothing left uncommitted" }
      : { ok: false, text: `${done.uncommitted} ${done.uncommitted === 1 ? "path" : "paths"} uncommitted` },
  ];
  if (pull === "none") lines.push({ ok: false, text: "No pull request open" });
  else if (pull !== null) lines.push({ ok: true, text: `PR ${pull.number} open` });
  return lines;
}

export function PhaseDoneCard(props: {
  done: PhaseDone;
  now: number;
  onWrite: () => void;
  onKeep: () => void;
  onCompact: () => void;
}) {
  const { done, now, onWrite } = props;
  const box = useRef<HTMLElement>(null);
  // ⌘↵ only while focus is in the card: in the message box it adds a line.
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      onWrite();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [onWrite]);
  const title = `Phase ${done.phase} · ${done.name} is done`;
  return (
    <section ref={box} className="kd-phase-done" aria-label={title}>
      <header className="kd-phase-done-head">
        <StatusRing state="done" size={14} />
        <h3 className="kd-phase-done-title">{title}</h3>
        <span className="kd-phase-done-by">checked by Klådler</span>
      </header>
      <ul className="kd-phase-done-checks">
        {checksOf(done, now).map((c) => (
          <li key={c.text} data-ok={c.ok}>
            <span aria-hidden="true">{c.ok ? "✓" : "✗"}</span>
            <span className="kd-sr-only">{c.ok ? "Passed: " : "Not passed: "}</span>
            {c.text}
          </li>
        ))}
      </ul>
      {done.tokens !== null && (
        <p className="kd-card-note">
          This session holds {thousands(done.tokens)} tokens. A new session with a handoff starts with little more than
          the handoff.
        </p>
      )}
      <footer className="kd-phase-done-actions">
        <Button variant="primary" kbd="⌘↵" onClick={onWrite}>
          Write the handoff
        </Button>
        <Button variant="secondary" onClick={props.onKeep}>
          Keep going here
        </Button>
        <Button variant="quiet" onClick={props.onCompact}>
          Compact instead
        </Button>
      </footer>
    </section>
  );
}

/**
 * A session's Phase done card for the last phase it ended, until the user picks a way on; nothing before a phase
 * ends. Keep going here and Compact instead put this phase's card away; the next phase brings its own.
 */
export function PhaseDoneFor(props: {
  /** Main's checks of the session's phases (`kladler.plan.onPhaseDone`); returns an unsubscribe. */
  watch: (fn: (done: PhaseDone | null) => void) => () => void;
  onWrite: () => void;
  onCompact: () => void;
}) {
  const { watch } = props;
  const [done, setDone] = useState<PhaseDone | null>(null);
  const [away, setAway] = useState<number | null>(null);
  useEffect(() => watch(setDone), [watch]);
  if (!done || away === done.phase) return null;
  return (
    <PhaseDoneCard
      done={done}
      now={Date.now()}
      onWrite={props.onWrite}
      onKeep={() => setAway(done.phase)}
      onCompact={() => {
        setAway(done.phase);
        props.onCompact();
      }}
    />
  );
}
