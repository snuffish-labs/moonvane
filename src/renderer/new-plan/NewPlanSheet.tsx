// The New plan sheet (plan PN2, board Written by hand): a plan's name, phases and steps written by hand. Save only keeps
// it as a file in the folder's docs/plans/; Start phase 1 saves it and runs it, as Run as phases does.

import type { PlanDraft } from "@moonvane/core/plan";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { PhaseEnding } from "../../main/plans/saved-plans.js";
import { slug } from "../../shared/slug.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type Next, StartsWith } from "../handoff/StartsWith.js";
import { modKey } from "../keys.js";
import { PlanEditor, usePlanEditing } from "./PlanEditor.js";
import { addPhase, blankPlan, counted, missing, written } from "./plan-draft.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The file from its folder, as the board writes it: `docs/plans/checkout-rewrite.md`. */
const inFolder = (file: string) => /docs[\\/]plans[\\/].*$/.exec(file)?.[0].replaceAll("\\", "/") ?? file;

/** Where the plan is kept, or will be: main puts a number after the name when it is taken. */
function whereText(name: string, file: string | null, git: boolean): string {
  if (file) return `${inFolder(file)}${git ? " · git-ignored" : ""}`;
  const named = slug(name, "");
  if (!named) return `docs/plans/ · named after the plan${git ? ", git-ignored" : ""}`;
  return `docs/plans/${named}.md${git ? " · git-ignored" : ""}`;
}

/** What each choice of Settings' At the end of a phase does. */
const AT_END: Record<PhaseEnding["phaseEnd"], string> = {
  auto: "Claude writes a handoff and the next phase starts on its own, in a fresh session with your own model and mode.",
  ask: "Claude writes a handoff and the handoff sheet opens. The next phase starts once you press Start there.",
  off: "The session shows a Phase done card. The next phase starts from the handoff you write there.",
};

function endText({ phaseEnd, git }: PhaseEnding, folder: string): string {
  // A handoff is kept in the repository, so without one no setting brings the next phase.
  if (!git)
    return `${folder} isn't in a git repository, which a handoff needs. Start each next phase from Run as phases.`;
  return `${AT_END[phaseEnd]} Change this in Settings › Sessions.`;
}

/** What follows a phase, read again when the window gets the focus back, as from the Settings window. */
function useEnding(read: () => Promise<PhaseEnding>, onError: (message: string) => void): PhaseEnding | null {
  const [ending, setEnding] = useState<PhaseEnding | null>(null);
  const latest = useRef({ read, onError });
  latest.current = { read, onError };
  useEffect(() => {
    const ask = () =>
      latest.current
        .read()
        .then(setEnding, (err: unknown) =>
          latest.current.onError(`Couldn't read what follows a phase: ${errorText(err)}`),
        );
    void ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, []);
  return ending;
}

/** Cancel, Save only and Start phase 1; or, before a plan with text in it is dropped, whether to. */
function Foot(props: {
  mac: boolean;
  asking: boolean;
  busy: string | null;
  lacks: string | null;
  keep: () => void;
  discard: () => void;
  cancel: () => void;
  saveOnly: () => void;
  start: () => void;
}) {
  const { mac, asking, busy, lacks } = props;
  const off = busy !== null || lacks !== null;
  if (asking)
    return (
      // Its own footer, not the other's buttons with new words, so Keep writing is new and takes the focus.
      <footer key="asking" className="kd-handoff-foot">
        <p className="kd-sheet-note" role="alert">
          Discard this plan? What you wrote isn't saved.
        </p>
        <Button variant="quiet" onClick={props.discard}>
          Discard
        </Button>
        <Button variant="primary" kbd="Esc" autoFocus onClick={props.keep}>
          Keep writing
        </Button>
      </footer>
    );
  return (
    <footer className="kd-handoff-foot">
      <p className="kd-sheet-note" role="status">
        {busy ?? lacks}
      </p>
      <Button variant="quiet" disabled={busy !== null} onClick={props.cancel}>
        Cancel
      </Button>
      <Button variant="secondary" kbd={modKey(mac, "S")} disabled={off} onClick={props.saveOnly}>
        Save only
      </Button>
      <Button variant="primary" kbd={modKey(mac, "↵")} disabled={off} onClick={props.start}>
        Start phase 1
      </Button>
    </footer>
  );
}

/** What a key does anywhere in the sheet: ⌘S saves, ⌘↵ starts, ⌥↵ adds a phase. */
function keyOf(e: KeyboardEvent, mac: boolean): "save" | "start" | "phase" | "none" {
  if (e.nativeEvent.isComposing || e.shiftKey) return "none";
  const enter = e.key === "Enter";
  if (e.altKey) return enter && !e.metaKey && !e.ctrlKey ? "phase" : "none";
  if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return "none";
  return enter ? "start" : e.key.toLowerCase() === "s" ? "save" : "none";
}

/** Mounted while open, for the project folder named `folder`. */
export function NewPlanSheet(props: {
  mac: boolean;
  folder: string;
  /** The model and mode picked on home, which phase 1 starts with until others are picked here. */
  picks: Next;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  ending: () => Promise<PhaseEnding>;
  /** Saves the plan as a new file, or over `file`, and resolves with where it is. */
  save: (draft: PlanDraft, file: string | null) => Promise<string>;
  /** Says where the plan went, once Save only has saved it. */
  onSaved: (text: string) => void;
  /** Starts phase 1 of the saved plan. */
  start: (file: string, next: Next) => Promise<void>;
  onClose: () => void;
}) {
  const { mac, folder, onClose } = props;
  const editing = usePlanEditing(blankPlan);
  const { draft } = editing;
  const [next, setNext] = useState(props.picks);
  const [error, setError] = useState<string | null>(null);
  /** The file this plan was saved to, and the plan as it was then: a start that failed leaves both. */
  const [saved, setSaved] = useState<{ file: string; draft: PlanDraft } | null>(null);
  // Said in the footer meanwhile; a second ⌘↵ would start a second session.
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const ending = useEnding(props.ending, setError);
  const git = ending?.git ?? false;
  const lacks = missing(draft);
  const main = useRef<HTMLDivElement>(null);

  const close = () => {
    if (busy !== null) return;
    if (asking) keep();
    else if (written(draft) && draft !== saved?.draft) setAsking(true);
    else onClose();
  };
  const keep = () => {
    setAsking(false);
    // Back to the phase you were in; the button that had the focus is gone.
    editing.edit({ draft, at: { phase: editing.phase, step: null } });
  };
  /** Saves the plan, then does `then` with its file; what fails is said, and the sheet stays. */
  const save = async (doing: string, then: (file: string) => Promise<void> | void, failed: string) => {
    if (busy !== null || lacks !== null || asking) return;
    setBusy(doing);
    setError(null);
    // A button that goes off drops the focus, and the next key would be the window's.
    if (document.activeElement instanceof HTMLButtonElement) main.current?.focus();
    let what = "Couldn't save the plan";
    try {
      const file = await props.save(draft, saved?.file ?? null);
      setSaved({ file, draft });
      what = failed;
      await then(file);
      onClose();
    } catch (err) {
      setError(`${what}: ${errorText(err)}`);
      setBusy(null);
    }
  };
  const saveOnly = () =>
    void save(
      "Saving the plan…",
      (file) => props.onSaved(`Saved the plan to ${inFolder(file)}`),
      "Couldn't close the plan",
    );
  const start = () =>
    void save("Starting phase 1…", (file) => props.start(file, next), "The plan is saved, but phase 1 didn't start");

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // The window behind has keys of its own: ⌘N would take the caret to home's box, ⌘1 the window to another session.
    e.stopPropagation();
    const act = {
      save: saveOnly,
      start,
      phase: () => busy === null && !asking && editing.edit(addPhase(draft)),
      none: null,
    }[keyOf(e, mac)];
    if (!act) return;
    e.preventDefault();
    act();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff"
        aria-label="New plan"
        initialFocus=".kd-newplan-title"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">New plan</h2>
            <p className="kd-sheet-note">
              In {folder}. Each phase runs in its own session{git && ", and a handoff joins them"}.
            </p>
          </div>
          <button type="button" className="kd-handoff-close" aria-label="Close, Esc" onClick={close}>
            <Kbd keys="Esc" />
          </button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" ref={main} tabIndex={-1}>
            <p className="kd-handoff-file">
              <span>{whereText(draft.name, saved?.file ?? null, git)}</span>
              <span>{counted(draft)}</span>
            </p>
            <PlanEditor editing={editing} mac={mac} readOnly={busy !== null || asking} />
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <aside className="kd-handoff-side" aria-label="How the plan runs">
            <StartsWith
              title="Phase 1 starts with"
              next={next}
              defaultModel={props.defaultModel}
              folder={folder}
              set={setNext}
            />
            <section className="kd-handoff-next">
              <h3 className="kd-handoff-caps">When a phase is done</h3>
              {ending && <p className="kd-sheet-note">{endText(ending, folder)}</p>}
            </section>
          </aside>
        </div>
        <Foot {...{ mac, asking, busy, lacks, keep, saveOnly, start }} discard={onClose} cancel={close} />
      </DialogContent>
    </Dialog>
  );
}
