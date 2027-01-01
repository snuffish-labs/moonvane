// A draft that changes a template you have (plan LB7, pictures A-1-fine, A-2-mistake and A-3-leaving): it is saved in the
// template's place, and only while that still holds what the draft was made from. When the file changed outside
// MoonVane since, both versions show as pictures (direction B, picked 2027-01-01, issue 2780).

import { useMemo, useState } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { SaveAs, TemplateDraft } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { errorText } from "../../error-text.js";
import { NameAndSave } from "../../surface/SaveTemplateButton.js";
import { Drawn } from "../Drawn.js";
import { draftTitle } from "../read-drafts.js";
import { mistakesIn } from "../shelves.js";
import { type Bench, Picture } from "./bench.js";
import { useGone } from "./use-gone.js";
import { whenIn } from "./words.js";

/** Puts a change in its template's place, and resolves with what to say. Rejects with why nothing was saved. */
export async function saveChange(drafts: TemplateDraftsBridge, draft: TemplateDraft): Promise<string> {
  const theirs = await drafts.saveOver(draft.id);
  if (theirs !== null)
    throw new Error(
      `someone changed “${draftTitle(draft)}” outside MoonVane since you began. The template stays as they left it.`,
    );
  return `Saved “${draftTitle(draft)}”. What it held before is in the system's trash.`;
}

/** Lets go of a change, and resolves with what to say. */
export async function discardChange(drafts: TemplateDraftsBridge, draft: TemplateDraft): Promise<string> {
  await drafts.remove(draft.id);
  return `Discarded the change to “${draftTitle(draft)}”. The draft is in the system's trash.`;
}

/** Saving and discarding the change on the bench, and resolving a file that changed outside MoonVane. */
export function useChange(
  drafts: TemplateDraftsBridge,
  bench: Bench,
  /** It is saved or discarded: what to say. */
  onDone: (said: string) => void,
  /** Says what went wrong once the view is gone. */
  notice: (text: string) => void,
) {
  const { draft, drawn, source, surface } = bench;
  const [busy, setBusy] = useState(false);
  const [theirs, setTheirs] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ why: string; saving: boolean } | null>(null);
  const gone = useGone();
  const run = (saving: boolean, act: () => Promise<string | null>) => {
    setBusy(true);
    setFailed(null);
    act()
      .then(
        (said) => {
          if (said !== null) onDone(said);
        },
        (err: unknown) => {
          const why = `Couldn't ${saving ? "save" : "discard"} the change: ${errorText(err)}`;
          if (gone.current) notice(why);
          else setFailed({ why, saving });
        },
      )
      .finally(() => setBusy(false));
  };
  const changed = !draft.untouched || (drawn !== null && source.text !== drawn.dsl);
  const trySave = (over?: string) =>
    run(true, async () => {
      await source.flush();
      const now = await drafts.saveOver(draft.id, over);
      if (now !== null) {
        if (!gone.current) {
          setTheirs(now);
          if (over !== undefined) {
            setFailed({
              why: "It changed again on disk while you looked. Check the newer version before keeping yours.",
              saving: false,
            });
          }
        }
        return null;
      }
      const held = over === undefined ? "before" : "on disk";
      return `Saved “${draftTitle(draft)}”. What it held ${held} is in the system's trash.`;
    });
  return {
    changed,
    theirs,
    failed,
    save: changed && surface && !busy && theirs === null ? () => trySave() : null,
    keepMine: theirs !== null && surface && !busy ? () => trySave(theirs) : null,
    keepTheirs:
      theirs !== null && !busy
        ? () =>
            run(false, async () => {
              await source.flush().catch(() => undefined);
              await drafts.remove(draft.id);
              return `Kept “${draftTitle(draft)}” as it is on disk. Your draft is in the system's trash.`;
            })
        : null,
    discard:
      changed && !busy
        ? () =>
            run(false, async () => {
              // Words the draft can't keep go with it all the same.
              await source.flush().catch(() => undefined);
              return discardChange(drafts, draft);
            })
        : null,
  };
}
export type Change = ReturnType<typeof useChange>;

/** Both versions as pictures, when the template's file was changed outside MoonVane before saving. */
export function CompareVersions(props: {
  change: Change;
  bench: Bench;
  /** The folder whose project's shelf Keep both can save to; null for none. */
  cwd: string | null;
  save: (as: SaveAs) => Promise<string>;
  onSaved: (said: string) => void;
}) {
  const { change, bench, cwd, save, onSaved } = props;
  const [open, setOpen] = useState(false);
  const { theirs } = change;
  const theirMistakes = useMemo(
    () => (theirs === null || theirs.trim() === "" ? [] : mistakesIn(theirs, bench.macros)),
    [theirs, bench.macros],
  );
  if (theirs === null) return null;
  const [firstMistake] = theirMistakes;
  return (
    <section className="kd-make-compare-wrap" aria-label="Compare both versions">
      <h3 className="kd-library-panel-head">Compare both versions</h3>
      <div className="kd-make-compare">
        <div className="kd-make-compare-card" data-side="mine">
          <div className="kd-make-compare-head">
            <strong>Your draft</strong>
            <span>in Drafts</span>
          </div>
          <div className="kd-make-compare-picture">
            <Picture bench={bench} />
          </div>
        </div>
        <div className="kd-make-compare-card" data-side="theirs">
          <div className="kd-make-compare-head">
            <strong>On disk</strong>
            <span>changed outside</span>
          </div>
          <div className="kd-make-compare-picture">
            {firstMistake ? (
              <div className="kd-make-nothing">
                <strong>Has a mistake</strong>
                <span>
                  Line {firstMistake.line}: {firstMistake.message}
                </span>
              </div>
            ) : (
              <Drawn source={theirs} macros={bench.macros} />
            )}
          </div>
        </div>
      </div>
      <div className="kd-library-actions">
        <Button variant="primary" disabled={!change.keepMine} onClick={() => change.keepMine?.()}>
          Keep mine
        </Button>
        <Button variant="secondary" disabled={!change.keepTheirs} onClick={() => change.keepTheirs?.()}>
          Keep theirs
        </Button>
        <NameAndSave
          {...{ cwd, save, onSaved, open }}
          surface={bench.surface}
          data={bench.data}
          onOpen={setOpen}
          name="Keep both"
          from={{ name: draftTitle(bench.draft), when: whenIn(bench.source.text) }}
          variant="quiet"
          align="end"
        />
      </div>
    </section>
  );
}

/** Why the change isn't saved or discarded, and the way to keep it beside a template that it can't be saved over. */
export function ChangeFailed(props: {
  change: Change;
  bench: Bench;
  /** The folder whose project's shelf it can go to; null for none. */
  cwd: string | null;
  save: (as: SaveAs) => Promise<string>;
  onSaved: (said: string) => void;
  /** True on the stage, where CompareVersions stands directly under this line rather than in a right panel. */
  stacked?: boolean;
}) {
  const { change, bench, cwd, save, onSaved, stacked } = props;
  const [open, setOpen] = useState(false);
  if (change.theirs !== null) {
    return (
      <>
        <div className="kd-library-waits kd-make-conflict" role="status">
          <p>
            <strong>Changed on disk since you started.</strong>{" "}
            {stacked
              ? "Compare both versions below, then choose what to keep."
              : "Compare both versions on the right, then choose what to keep."}
          </p>
        </div>
        {change.failed && (
          <p className="kd-library-error" role="alert">
            {change.failed.why}
          </p>
        )}
      </>
    );
  }
  if (!change.failed) return null;
  const { why, saving } = change.failed;
  return (
    <div className="kd-make-folder">
      <p className="kd-library-error" role="alert">
        {why}
      </p>
      {saving && (
        <NameAndSave
          {...{ cwd, save, onSaved, open }}
          surface={bench.surface}
          data={bench.data}
          onOpen={setOpen}
          name="Save as a new template"
          from={{ name: draftTitle(bench.draft), when: whenIn(bench.source.text) }}
          variant="quiet"
          align="end"
        />
      )}
    </div>
  );
}
