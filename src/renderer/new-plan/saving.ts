// Save only and Start phase 1 in the New plan sheet (plan PN2): both keep the plan as a file first.

import type { PlanDraft } from "@moonvane/core/plan";
import { type RefObject, useState } from "react";
import { errorText } from "../error-text.js";
import type { Next } from "../handoff/StartsWith.js";
import type { News } from "../window/messages.js";
import { missing } from "./plan-draft.js";

/** The file from its folder, as the board writes it: `docs/plans/checkout-rewrite.md`. */
export const inFolder = (file: string) => /docs[\\/]plans[\\/].*$/.exec(file)?.[0].replaceAll("\\", "/") ?? file;

export function useSaving(props: {
  draft: PlanDraft;
  /** Takes the focus from a button that goes off. */
  main: RefObject<HTMLElement | null>;
  next: Next;
  save: (draft: PlanDraft, file: string | null) => Promise<string>;
  onSaved: (said: News) => void;
  start: (file: string, next: Next) => Promise<void>;
  onClose: () => void;
}) {
  const { draft, main, next } = props;
  const [error, setError] = useState<string | null>(null);
  /** The file this plan was saved to, and the plan as it was then: a start that failed leaves both. */
  const [saved, setSaved] = useState<{ file: string; draft: PlanDraft } | null>(null);
  // Said in the footer meanwhile; a second ⌘↵ would start a second session.
  const [busy, setBusy] = useState<string | null>(null);
  const file = saved?.file ?? null;
  /** Saves the plan, then does `then` with its file; what fails is said, and the sheet stays. */
  const save = async (doing: string, then: (file: string) => Promise<void> | void, failed: string) => {
    if (busy !== null || missing(draft) !== null) return;
    setBusy(doing);
    setError(null);
    // A button that goes off drops the focus, and the next key would be the window's.
    if (document.activeElement instanceof HTMLButtonElement) main.current?.focus();
    let what = "Couldn't save the plan";
    try {
      const kept = await props.save(draft, file);
      setSaved({ file: kept, draft });
      what = failed;
      await then(kept);
      props.onClose();
    } catch (err) {
      setError(`${what}: ${errorText(err)}`);
      setBusy(null);
    }
  };
  return {
    /** Where the plan is kept, once it is. */
    file,
    /** Nothing has changed since it was. */
    saved: draft === saved?.draft,
    ...{ busy, error, setError },
    save: () =>
      void save(
        "Saving the plan…",
        (kept) => props.onSaved({ news: `Saved the plan to ${inFolder(kept)}` }),
        "Couldn't close the plan",
      ),
    start: () =>
      void save("Starting phase 1…", (kept) => props.start(kept, next), "The plan is saved, but phase 1 didn't start"),
  };
}
