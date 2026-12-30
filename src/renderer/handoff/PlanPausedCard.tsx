// Paused plan band (PL4, board PL4-paused-plan): shown over the message box on relaunch when a phase finished and
// MoonVane was closed before the next one ran. One press starts it, from the saved handoff or one written first.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PausedPlan } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, windowKey } from "../keys.js";

/** What the band says before the phase has a handoff, and once only the next phase's session is missing. */
const UNSAVED = {
  meta: "closed before handoff",
  finished: "while",
  note: () => ", with no handoff saved yet.",
  busy: "Writing handoff and starting",
  go: () => "Write handoff & continue",
};
const SAVED = {
  meta: "closed between phases",
  finished: "before",
  note: (paused: PausedPlan) => `. Its handoff is saved, but Phase ${paused.nextPhase} didn't get going.`,
  busy: "Starting",
  go: (paused: PausedPlan) => `Start Phase ${paused.nextPhase}`,
};

export function PlanPausedCard(props: {
  title: string | null;
  file: string;
  paused: PausedPlan;
  onContinue: () => Promise<void>;
  onLeavePaused: () => Promise<void>;
  mac?: boolean;
}) {
  const { title, file, paused, onContinue, onLeavePaused, mac = isMac() } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const go = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    onContinue().catch((err: unknown) => {
      inFlight.current = false;
      if (!mounted.current) return;
      setBusy(false);
      setError(`Couldn't continue the plan: ${errorText(err)}`);
    });
  }, [onContinue]);

  const dismiss = () => {
    if (inFlight.current) return;
    setError(null);
    onLeavePaused().catch((err: unknown) => {
      if (mounted.current) setError(`Couldn't dismiss: ${errorText(err)}`);
    });
  };

  // ⌘↵ only while focus is in the band: in the message box it adds a line.
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter") return;
      e.preventDefault();
      go();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [go, mac]);

  const words = paused.handoff === undefined ? UNSAVED : SAVED;
  const head = title ? `Plan paused · ${title}` : "Plan paused";
  return (
    <section ref={box} className="kd-band kd-plan-paused" aria-label={head}>
      <BandHead ring="waiting" label={head} meta={words.meta} more={0} />
      <p className="kd-plan-paused-heading">
        Phase {paused.phase} finished {words.finished} MoonVane was closed. Continue to Phase {paused.nextPhase}?
      </p>
      <p className="kd-plan-paused-note">
        <code>{file}</code> ticks Phase {paused.phase} ({paused.name}){words.note(paused)}
      </p>
      {busy && (
        <p className="kd-plan-paused-note" role="status">
          {words.busy} Phase {paused.nextPhase}…
        </p>
      )}
      {error && (
        <p className="kd-plan-paused-error" role="alert">
          {error}
        </p>
      )}
      <footer className="kd-plan-paused-actions">
        <Button variant="quiet" disabled={busy} onClick={dismiss}>
          Leave paused
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy} onClick={go}>
          {words.go(paused)}
        </Button>
      </footer>
    </section>
  );
}
