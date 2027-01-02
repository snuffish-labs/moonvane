// The New plan sheet: Claude drafts a plan from a goal (plan PN3) and changes it as you ask (PN4), or you write it by hand
// (PN2). Save only keeps it as a file in the folder's docs/plans/; Start phase 1 saves it and runs it.

import type { PlanDraft } from "@moonvane/core/plan";
import type { PlanChange } from "@moonvane/core/plan-draft";
import type { ProviderId } from "@moonvane/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { PhaseEnding } from "../../main/plans/saved-plans.js";
import { slug } from "../../shared/slug.js";
import { Button } from "../../ui/components/Button.js";
import { isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { type Next, StartsWith } from "../handoff/StartsWith.js";
import { Working } from "../handoff/Working.js";
import { modKey } from "../keys.js";
import { providerName } from "../parts/provider-badge.js";
import { CommitChoice } from "../session-menu/CommitChoice.js";
import { type FromSession, RunIn, type RunPlace } from "../session-menu/RunIn.js";
import type { News } from "../window/messages.js";
import { AskClaude } from "./AskClaude.js";
import { type Changing, useChanging } from "./changing.js";
import { type Drafting, useDrafting } from "./drafting.js";
import { GoalStep } from "./GoalStep.js";
import { type PlanEditing, PlanEditor, usePlanEditing } from "./PlanEditor.js";
import { addPhase, blankPlan, counted, missing, written } from "./plan-draft.js";
import { inFolder, useSaving } from "./saving.js";

/** Where the plan is kept, or will be: main puts a number after the name when it is taken. */
function whereText(name: string, file: string | null, git: boolean): string {
  if (file) return `${inFolder(file)}${git ? " · git-ignored" : ""}`;
  const named = slug(name, "");
  if (!named) return `docs/plans/ · named after the plan${git ? ", git-ignored" : ""}`;
  return `docs/plans/${named}.md${git ? " · git-ignored" : ""}`;
}

/** What each choice of Settings' At the end of a phase does. */
function atEndText(phaseEnd: PhaseEnding["phaseEnd"], who: string): string {
  return {
    auto: `${who} writes a handoff and the next phase starts on its own, in a fresh session with your own model and mode.`,
    ask: `${who} writes a handoff and the handoff sheet opens. The next phase starts once you press Start there.`,
    off: "The session shows a Phase done card. The next phase starts from the handoff you write there.",
  }[phaseEnd];
}

function endText({ phaseEnd, git }: PhaseEnding, folder: string, who: string): string {
  // A handoff is kept in the repository, so without one no setting brings the next phase.
  if (!git)
    return `${folder} isn't in a git repository, which a handoff needs. Start each next phase from Run as phases.`;
  return `${atEndText(phaseEnd, who)} Change this in Settings › Sessions.`;
}

/** What follows a phase, read again when the window gets the focus back. */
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

type AskKind = "discard" | "replace" | "undo";

/** What the footer asks before something you wrote goes, and the button that does it. */
function askFor(kind: AskKind, who: string): { note: string; yes: string } {
  return {
    discard: { note: "Discard this plan? What you wrote isn't saved.", yes: "Discard" },
    replace: { note: `Replace this plan? ${who}'s draft takes its place.`, yes: "Replace it" },
    undo: { note: "Undo the change? What you wrote since goes too.", yes: "Undo it" },
  }[kind];
}

/** The footer's note and buttons; or, before something you wrote goes, whether it may. */
function Foot(props: {
  asking: AskKind | null;
  who: string;
  yes: (to: AskKind) => void;
  keep: () => void;
  note: string | null;
  cancel: (() => void) | null;
  children: ReactNode;
}) {
  const { asking, who, cancel } = props;
  if (asking) {
    const asked = askFor(asking, who);
    return (
      // Its own footer, not the other's buttons with new words, so Keep writing is new and takes the focus.
      <footer key="asking" className="kd-handoff-foot">
        <p className="kd-sheet-note" role="alert">
          {asked.note}
        </p>
        <Button variant="quiet" onClick={() => props.yes(asking)}>
          {asked.yes}
        </Button>
        <Button variant="primary" kbd="Esc" autoFocus onClick={props.keep}>
          Keep writing
        </Button>
      </footer>
    );
  }
  return (
    <footer className="kd-handoff-foot">
      <p className="kd-sheet-note" role="status">
        {props.note}
      </p>
      <Button variant="quiet" disabled={cancel === null} onClick={cancel ?? undefined}>
        Cancel
      </Button>
      {props.children}
    </footer>
  );
}

/** What a key does anywhere in the sheet: its shortcut saves, ⌘↵ starts, ⌥↵ adds a phase. */
function keyOf(e: KeyboardEvent, mac: boolean): "save" | "start" | "phase" | "none" {
  if (e.nativeEvent.isComposing) return "none";
  if (isKey(e.nativeEvent, "plan.save", mac)) return "save";
  if (e.shiftKey) return "none";
  const enter = e.key === "Enter";
  if (e.altKey) return enter && !e.metaKey && !e.ctrlKey ? "phase" : "none";
  if (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return "none";
  return enter ? "start" : "none";
}

/** What the sheet says under its name, on the goal step, of the assistant's plan and of your own. */
const aboutText = (folder: string, of: "goal" | "drafted" | "own", git: boolean, who: string) =>
  ({
    goal: `${who} reads ${folder} and splits the work into phases, one session each.`,
    drafted: `${who} read ${folder} and drafted this. Edit anything; nothing runs until you start it.`,
    own: `In ${folder}. Each phase runs in its own session${git ? ", and a handoff joins them" : ""}.`,
  })[of];

/** Whether a plan started in a new session runs in this folder or in a new worktree (plan WM3). */
function WorktreeChoice(props: { value: boolean; disabled: boolean; set: (worktree: boolean) => void }) {
  return (
    <section className="kd-run-phase-group" aria-label="Where the plan runs">
      <h3 className="kd-handoff-caps">Worktree</h3>
      <label className="kd-run-phase-place" data-disabled={props.disabled || undefined}>
        <input
          type="checkbox"
          checked={props.value}
          disabled={props.disabled}
          onChange={(e) => props.set(e.target.checked)}
        />
        <span>
          <b>Start in a new worktree</b>
          <span className="kd-sheet-note">
            Phase 1 starts on a new branch and every later phase stays in that worktree.
          </span>
        </span>
      </label>
    </section>
  );
}

/** Beside the plan: what it is for, where phase 1 runs and what a new session starts with, and what follows a phase. */
function Side(
  props: {
    goal: string | null;
    ending: PhaseEnding | null;
    session: FromSession | null;
    where: RunPlace;
    setWhere: (where: RunPlace) => void;
    worktree: boolean;
    setWorktree: (worktree: boolean) => void;
    commitEachPhase: boolean;
    setCommitEachPhase: (commitEachPhase: boolean) => void;
    busy: boolean;
  } & Omit<Parameters<typeof StartsWith>[0], "title">,
) {
  const {
    goal,
    ending,
    session,
    where,
    setWhere,
    worktree,
    setWorktree,
    commitEachPhase,
    setCommitEachPhase,
    busy,
    ...starts
  } = props;
  const who = providerName(starts.provider);
  return (
    <aside className="kd-handoff-side" aria-label="How the plan runs">
      {goal && (
        <section className="kd-handoff-next">
          <h3 className="kd-handoff-caps">Goal</h3>
          <p className="kd-newplan-goal">{goal}</p>
        </section>
      )}
      {session && <RunIn session={session} folder={starts.folder} where={where} disabled={busy} set={setWhere} />}
      {where === "new" && <StartsWith title="Phase 1 starts with" {...starts} />}
      {where === "new" && ending?.git && <WorktreeChoice value={worktree} disabled={busy} set={setWorktree} />}
      <CommitChoice value={commitEachPhase} disabled={busy} set={setCommitEachPhase} />
      <section className="kd-handoff-next">
        <h3 className="kd-handoff-caps">When a phase is done</h3>
        {ending && <p className="kd-sheet-note">{endText(ending, starts.folder, who)}</p>}
      </section>
    </aside>
  );
}

/** The plan to edit, with its file over it and the line to tell the assistant what it is for under it. */
function EditStep(props: {
  editing: PlanEditing;
  mac: boolean;
  git: boolean;
  file: string | null;
  error: string | null;
  drafting: Drafting;
  changing: Changing;
  readOnly: boolean;
  who: string;
  onDraft: () => void;
  onUndo: () => void;
}) {
  const { editing, error, drafting, changing, readOnly, who } = props;
  const { running, change } = changing;
  const { draft } = editing;
  return (
    <>
      <p className="kd-handoff-file">
        <span>{whereText(draft.name, props.file, props.git)}</span>
        <span>{counted(draft)}</span>
      </p>
      {draft.note && (
        <p className="kd-newplan-scope-note" role="status">
          {draft.note}
        </p>
      )}
      <PlanEditor editing={editing} mac={props.mac} readOnly={readOnly} busy={running} marks={change?.marks} />
      {error && (
        <p className="kd-sheet-note kd-sheet-error" role="alert">
          {error}
        </p>
      )}
      {running && <Working>Changing the plan…</Working>}
      {change && !running && (
        <div className="kd-newplan-did">
          <span role="status">{change.did}</span>
          <Button variant="quiet" disabled={readOnly} onClick={props.onUndo}>
            Undo the change
          </Button>
        </div>
      )}
      <AskClaude
        box={changing.box}
        words={drafting.words}
        setWords={drafting.setWords}
        disabled={readOnly}
        {...(drafting.drafted
          ? { label: `Ask ${who} to change it, such as “split phase 2”`, act: "Change it", onAsk: changing.start }
          : { label: `Or tell ${who} what the plan is for`, act: "Draft it", onAsk: props.onDraft })}
      />
    </>
  );
}

/** What the footer offers beside Cancel on each step. */
function StepButtons(props: { mac: boolean; drafting: Drafting; off: boolean; save: () => void; start: () => void }) {
  const { mac, drafting, off } = props;
  const chips = useKeys(mac);
  const { step, goal, failure } = drafting;
  if (step === "edit")
    return (
      <>
        <Button variant="secondary" kbd={chips("plan.save")} disabled={off} onClick={props.save}>
          Save only
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={off} onClick={props.start}>
          Start phase 1
        </Button>
      </>
    );
  return (
    <>
      <Button variant="secondary" onClick={drafting.writeMyself}>
        Write it myself
      </Button>
      {step === "goal" && (
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={goal.trim() === ""} onClick={drafting.start}>
          {failure ? "Try again" : "Draft the phases"}
        </Button>
      )}
    </>
  );
}

/** The place picked, but a new session from home and once the session stopped while the plan was written. */
const placeOf = (from: FromSession | null, picked: RunPlace): RunPlace => (from?.whyNot === null ? picked : "new");

/** Mounted while open, for the project folder named `folder`. */
export function NewPlanSheet(props: {
  mac: boolean;
  folder: string;
  /** The provider that drafts and runs the plan; absent defaults to Claude. */
  provider?: ProviderId | undefined;
  /** The session it was opened from, and where the phase was to run there; null from home. */
  from: (FromSession & { where: RunPlace }) | null;
  /** The model and mode picked on home, which phase 1 starts with until others are picked here. */
  picks: Next;
  /** What was written on home, which the plan is made from. */
  goal: string;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  ending: () => Promise<PhaseEnding>;
  /** Has the assistant draft a plan from a goal; null when it was stopped. */
  draftFrom: (goal: string) => Promise<PlanDraft | null>;
  /** Has the assistant change the plan as asked; null when it was stopped. */
  change: (draft: PlanDraft, asked: string) => Promise<PlanChange | null>;
  /** Stops the draft or the change. */
  cancelDraft: () => void;
  /** Saves the plan as a new file, or over `file`, and resolves with where it is. */
  save: (draft: PlanDraft, file: string | null) => Promise<string>;
  /** Says where the plan went, once Save only has saved it. */
  onSaved: (said: News) => void;
  /** Whether Start in a new worktree starts checked (e.g. opened from Home with New worktree picked). */
  initialWorktree?: boolean | undefined;
  /** Runs phase 1 of the saved plan, in the session the sheet was opened from or a new one on `next`. */
  start: (file: string, next: Next, where: RunPlace, commitEachPhase: boolean, worktree?: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { mac, folder, provider, from, onClose } = props;
  const who = providerName(provider);
  const editing = usePlanEditing(blankPlan);
  const { draft } = editing;
  const main = useRef<HTMLDivElement>(null);
  const drafting = useDrafting({
    editing,
    main,
    goal: props.goal,
    ask: props.draftFrom,
    cancel: props.cancelDraft,
    provider,
  });
  const { step, goal, words, drafted, failure } = drafting;
  const [next, setNext] = useState(props.picks);
  const [picked, setPicked] = useState<RunPlace>(from?.where ?? "new");
  const [worktree, setWorktree] = useState(props.initialWorktree ?? false);
  const [commitEachPhase, setCommitEachPhase] = useState(true);
  const where = placeOf(from, picked);
  const [asking, setAsking] = useState<AskKind | null>(null);
  const gitRef = useRef(false);
  const { file, saved, busy, error, setError, save, start } = useSaving({
    ...{ draft, main, next, save: props.save, onSaved: props.onSaved, onClose },
    start: (kept, next) =>
      where === "new" && gitRef.current && worktree
        ? props.start(kept, next, where, commitEachPhase, true)
        : props.start(kept, next, where, commitEachPhase),
  });
  const changing = useChanging({
    ...{ editing, words, setWords: drafting.setWords, setError, ask: props.change, cancel: props.cancelDraft },
    provider,
  });
  const locked = busy !== null || changing.running;
  const ending = useEnding(props.ending, setError);
  const git = ending?.git ?? false;
  gitRef.current = git;
  const lacks = missing(draft);

  const keep = () => {
    setAsking(null);
    if (step === "edit") editing.refocus();
  };
  const yes = (to: AskKind) => {
    setAsking(null);
    ({ discard: onClose, replace: drafting.start, undo: changing.undo })[to]();
  };
  const close = () => {
    if (busy !== null) return;
    if (asking) return keep();
    if (step === "drafting") return drafting.stop();
    if (changing.running) return changing.stop();
    if ((written(draft) && !saved) || drafting.unkept(saved)) setAsking("discard");
    else onClose();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // The window behind has keys of its own: ⌘N would take the caret to home's box, ⌘1 the window to another session.
    e.stopPropagation();
    const key = keyOf(e, mac);
    if (key === "none") return;
    e.preventDefault();
    if (asking) return;
    if (step === "goal" && key === "start") drafting.start();
    if (step === "edit" && !locked) ({ save, start, phase: () => editing.edit(addPhase(draft)) })[key]();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className={`kd-sheet kd-handoff${step === "edit" ? "" : " kd-newplan-short"}`}
        aria-label="New plan"
        initialFocus=".kd-newplan-goalbox"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">New plan</h2>
            <p className="kd-sheet-note">
              {aboutText(folder, step === "edit" ? (drafted ? "drafted" : "own") : "goal", git, who)}
            </p>
          </div>
          <Button variant="quiet" kbd="Esc" onClick={close}>
            Close
          </Button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" ref={main} tabIndex={-1}>
            {step === "edit" ? (
              <EditStep
                {...{ editing, mac, git, file, error, drafting, changing, who }}
                readOnly={locked || asking !== null}
                onDraft={() => (written(draft) ? setAsking("replace") : drafting.start())}
                onUndo={() => (changing.edited ? setAsking("undo") : changing.undo())}
              />
            ) : (
              <GoalStep
                goal={goal}
                setGoal={drafting.setGoal}
                drafting={step === "drafting"}
                failure={failure}
                asking={asking !== null}
                provider={provider}
              />
            )}
          </div>
          {step === "edit" && (
            <Side
              goal={draft.goal}
              ending={ending}
              session={from}
              where={where}
              setWhere={setPicked}
              worktree={worktree}
              setWorktree={setWorktree}
              commitEachPhase={commitEachPhase}
              setCommitEachPhase={setCommitEachPhase}
              busy={busy !== null}
              next={next}
              defaultModel={props.defaultModel}
              provider={provider}
              folder={folder}
              set={setNext}
            />
          )}
        </div>
        <Foot
          asking={asking}
          who={who}
          yes={yes}
          keep={keep}
          note={
            {
              goal: failure ? "What you wrote is still here." : "Drafting changes no files.",
              drafting: null,
              edit: busy ?? lacks,
            }[step]
          }
          cancel={busy === null ? close : null}
        >
          <StepButtons mac={mac} drafting={drafting} off={locked || lacks !== null} save={save} start={start} />
        </Foot>
      </DialogContent>
    </Dialog>
  );
}
