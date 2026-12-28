// Changing the words of a draft in place, before a push or after one (issue 1861).

import { useState } from "react";
import { type DraftComment, suggestionOf, wholeLines } from "../review/comments.js";
import type { DraftEdits } from "../review/Drafts.js";
import type { PullDraft } from "./drafts.js";

/**
 * The draft being edited and what its box does. What is typed is held here, so it lasts while a push moves the draft.
 * Only the words change: the line and the commit stay those it was written on.
 */
export function useDraftEdits(props: {
  drafts: readonly PullDraft[];
  follow: { origin: (draft: DraftComment) => PullDraft; wasOf: DraftEdits["wasOf"] };
  /** Keeps the drafts without moving the focus. */
  keep: (drafts: PullDraft[]) => void;
  refocus: () => void;
}): DraftEdits & { save: () => void } {
  const { drafts, follow, keep, refocus } = props;
  const [editing, setEditing] = useState<{ draft: PullDraft; text: string } | null>(null);
  const save = () => {
    setEditing(null);
    if (!editing?.text.trim() || editing.text === editing.draft.text) return;
    const { draft, text } = editing;
    // A suggested change replaces its lines whole, as when it is written.
    const edited = { ...(suggestionOf(text) ? wholeLines(draft) : draft), text };
    keep(drafts.map((d) => (d === draft ? edited : d)));
  };
  return {
    save,
    textOf: (d) => (editing && editing.draft === follow.origin(d) ? editing.text : null),
    wasOf: follow.wasOf,
    onEdit: (d) => {
      // One is edited at a time: what was typed in another is kept.
      save();
      const draft = follow.origin(d);
      setEditing({ draft, text: draft.text });
    },
    onText: (text) => setEditing((e) => e && { ...e, text }),
    onSave: () => {
      save();
      refocus();
    },
    onCancel: () => {
      setEditing(null);
      refocus();
    },
  };
}
