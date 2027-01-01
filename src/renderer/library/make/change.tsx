// A draft that changes a template you have (plan LB7, pictures A-1-fine, A-2-mistake and A-3-leaving): it is saved in the
// template's place, and only while that still holds what the draft was made from.

import { useState } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import type { SaveAs, TemplateDraft } from "../../../shared/templates.js";
import { errorText } from "../../error-text.js";
import { NameAndSave } from "../../surface/SaveTemplateButton.js";
import { draftTitle } from "../read-drafts.js";
import type { Bench } from "./bench.js";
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

/** Saving and discarding the change on the bench, each null while it can't be done. */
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
  const [failed, setFailed] = useState<{ why: string; saving: boolean } | null>(null);
  const gone = useGone();
  const run = (saving: boolean, act: () => Promise<string>) => {
    setBusy(true);
    setFailed(null);
    act()
      // The draft went with it, and the view with that.
      .then(onDone, (err: unknown) => {
        const why = `Couldn't ${saving ? "save" : "discard"} the change: ${errorText(err)}`;
        if (gone.current) notice(why);
        else setFailed({ why, saving });
      })
      .finally(() => setBusy(false));
  };
  const changed = !draft.untouched || (drawn !== null && source.text !== drawn.dsl);
  return {
    changed,
    failed,
    save:
      changed && surface && !busy
        ? () =>
            run(true, async () => {
              await source.flush();
              return saveChange(drafts, draft);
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

/** Why the change isn't saved or discarded, and the way to keep it beside a template that it can't be saved over. */
export function ChangeFailed(props: {
  change: Change;
  bench: Bench;
  /** The folder whose project's shelf it can go to; null for none. */
  cwd: string | null;
  save: (as: SaveAs) => Promise<string>;
  onSaved: (said: string) => void;
}) {
  const { change, bench, cwd, save, onSaved } = props;
  const [open, setOpen] = useState(false);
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
