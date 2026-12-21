// The Phase done card in a plan session's chat (plan M4 HO2c, board I · 1 A phase ends): the phase the plan file now
// ticks, MoonVane's own checks of it, and the way on: Write the handoff (⌘↵), Keep going here, or Compact instead.

import { useEffect, useRef, useState } from "react";
import type { PhaseDone } from "../../phase-checks.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isMac, modKey } from "../keys.js";
import { ageOf } from "../window/sessions.js";

/** "612k": tokens in thousands, as the strip's meter writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

type Line = { ok: boolean; text: string };

/** The last test run: passed or failed, how long ago, and how many passed if it said. */
function testsLine(tests: PhaseDone["tests"], now: number): Line {
  if (tests === null) return { ok: false, text: "No test run in this session" };
  const age = Number.isFinite(tests.at) ? ageOf(Math.max(0, now - tests.at)) : null;
  const when = age === null ? "" : age === "now" ? " just now" : ` ${age} ago`;
  const count = tests.count === null ? "" : ` · ${tests.count}`;
  return { ok: tests.passed, text: `Tests ${tests.passed ? "passed" : "failed"}${when}${count}` };
}

/** Uncommitted paths and the pull request. Clean and open share a line, as the board has them; a line that fails stands alone so its ✗ is clear. */
function gitLines(uncommitted: number, pull: PhaseDone["pull"]): Line[] {
  const open = pull !== null && pull !== "none" ? `PR ${pull.number} open` : null;
  const lines: Line[] =
    uncommitted === 0
      ? [{ ok: true, text: `Nothing left uncommitted${open ? ` · ${open}` : ""}` }]
      : [{ ok: false, text: `${uncommitted} ${uncommitted === 1 ? "path" : "paths"} uncommitted` }];
  if (pull === "none") lines.push({ ok: false, text: "No pull request open" });
  else if (open && uncommitted > 0) lines.push({ ok: true, text: open });
  return lines;
}

/** Each check as a line: whether it passed, and what MoonVane found. A check that couldn't run has no line. */
function checksOf(done: PhaseDone, now: number): Line[] {
  return [
    { ok: done.ticked, text: `${done.file} ${done.ticked ? "ticks" : "doesn't tick"} phase ${done.phase}` },
    testsLine(done.tests, now),
    ...gitLines(done.uncommitted, done.pull),
  ];
}

export function PhaseDoneCard(props: {
  done: PhaseDone;
  now: number;
  onWrite: () => void;
  onKeep: () => void;
  onCompact: () => void;
  mac?: boolean;
}) {
  const { done, now, onWrite, mac = isMac() } = props;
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
        <span className="kd-phase-done-by">checked by MoonVane</span>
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
        <Button variant="primary" kbd={modKey(mac, "↵")} onClick={onWrite}>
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
  /** Main's checks of the session's phases (`moonvane.plan.onPhaseDone`); returns an unsubscribe. */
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
