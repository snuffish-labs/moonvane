// Run a phase (PN6, board PN-run-here), from a session's menus: which plan's next phase, and whether it runs in the
// session, which keeps what it knows, or in a new one.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { KEYED, PlanWords } from "../home/PlanMenu.js";
import { isMac, modKey } from "../keys.js";
import { errorText } from "../window/actions.js";
import "./run-phase.css";

type RunIn = "this" | "new";

/** Mounted while open. A failure stays in the dialog, so another plan can be picked. */
export function RunPhase(props: {
  /** The name of the session's folder. */
  folder: string;
  /** How full the session's context is; null when it isn't known. */
  context: { percent: number } | null;
  /** Why the phase can't run in this session; null when it can. */
  whyNot: string | null;
  read: () => Promise<OpenPlan[]>;
  /** Runs the next phase of a plan, or of one the user picks when `file` is null; false when they pick none. */
  run: (file: string | null, where: RunIn) => Promise<boolean>;
  onClose: () => void;
}) {
  const { folder, context, whyNot, read, run, onClose } = props;
  const [plans, setPlans] = useState<OpenPlan[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [picked, setPicked] = useState<RunIn>("this");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const plan = plans?.find((p) => p.file === file);
  const where = whyNot === null ? picked : "new";
  // Read once, as the dialog opens: the window hands in a new function on every render.
  const readPlans = useRef(read);
  useEffect(() => {
    readPlans.current().then(
      (found) => {
        setPlans(found);
        setFile(found[0]?.file ?? null);
      },
      (err: unknown) => {
        setPlans([]);
        setError(`Couldn't read the folder's plans: ${errorText(err)}`);
      },
    );
  }, []);
  // What is disabled while a phase starts loses the focus, and the keys must keep acting in the dialog.
  useEffect(() => {
    if (busy) main.current?.focus();
  }, [busy]);

  const start = (from: string | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run(from, where).then(
      (ran) => (ran ? onClose() : setBusy(false)),
      (err: unknown) => {
        setBusy(false);
        setError(errorText(err));
      },
    );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The window behind it has keys of its own.
    e.stopPropagation();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (plan) start(plan.file);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || busy) return;
    const keyed = plans?.slice(0, KEYED)[Number(e.key) - 1];
    if (keyed) setFile(keyed.file);
    else if (e.key.toLowerCase() === "o") start(null);
    else return;
    e.preventDefault();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff kd-run-phase"
        aria-label="Run a phase"
        initialFocus=".kd-handoff-main"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">Run a phase</h2>
            <p className="kd-sheet-note">The next phase of a plan in {folder}.</p>
          </div>
          <button type="button" className="kd-handoff-close" aria-label="Close, Esc" disabled={busy} onClick={onClose}>
            <Kbd keys="Esc" />
          </button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" ref={main} tabIndex={-1}>
            <section className="kd-run-phase-group">
              <h3 id="kd-run-phase-plan" className="kd-handoff-caps">
                Plan
              </h3>
              {plans === null && <p className="kd-sheet-note">Reading the folder's plans…</p>}
              {plans?.length === 0 && error === null && (
                <p className="kd-sheet-note">{folder} has no plan with a phase left to do.</p>
              )}
              {plans && plans.length > 0 && (
                <RadioGroup
                  className="kd-run-phase-list"
                  aria-labelledby="kd-run-phase-plan"
                  value={file ?? ""}
                  disabled={busy}
                  onValueChange={(v) => setFile(String(v))}
                >
                  {plans.map((p, i) => (
                    // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                    <label key={p.file} className="kd-run-phase-plan" title={p.file}>
                      <Radio value={p.file} className="kd-sr-only" />
                      <PlanWords plan={p} at={i} />
                    </label>
                  ))}
                </RadioGroup>
              )}
              <div>
                <Button variant="quiet" kbd="O" disabled={busy} onClick={() => start(null)}>
                  Choose a plan file…
                </Button>
              </div>
            </section>
            <section className="kd-run-phase-group">
              <h3 id="kd-run-phase-in" className="kd-handoff-caps">
                Run in
              </h3>
              <RadioGroup
                className="kd-run-phase-list"
                aria-labelledby="kd-run-phase-in"
                value={where}
                disabled={busy}
                onValueChange={(v) => setPicked(v === "new" ? "new" : "this")}
              >
                <Place value="this" name="This session" disabled={whyNot !== null}>
                  {whyNot ??
                    `Claude keeps what it knows from here, and its model and mode.${context ? ` Context is ${Math.round(context.percent)}% full.` : ""}`}
                </Place>
                <Place value="new" name="A new session">
                  Starts with only the plan, in {folder}.
                </Place>
              </RadioGroup>
            </section>
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <footer className="kd-handoff-foot">
          <span className="kd-home-gap" />
          <Button variant="quiet" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            kbd={modKey(isMac(), "↵")}
            disabled={!plan || busy}
            onClick={() => plan && start(plan.file)}
          >
            {plan ? `Run phase ${plan.next.number}` : "Run the phase"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/** One of Run in's places: its name, and what running there means. */
function Place(props: { value: RunIn; name: string; disabled?: boolean; children: ReactNode }) {
  const { value, name, disabled = false, children } = props;
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
    <label className="kd-run-phase-place" data-disabled={disabled || undefined}>
      <Radio value={value} disabled={disabled} className="kd-sr-only" />
      <span className="kd-run-phase-dot" aria-hidden="true" />
      <span>
        <b>{name}</b>
        <span className="kd-sheet-note">{children}</span>
      </span>
    </label>
  );
}
