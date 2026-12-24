// Ask for re-review (plan M6, YP7): a note to every reviewer of your own pull request, sent to Azure DevOps only on Post.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { isMac, modKey } from "../keys.js";
import { useLate } from "./refused.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Mounted while open. `draft` is MoonVane's first take on the note; Azure DevOps mentions every one of `reviewers` ahead
 * of it, so each is told. ⌘↵ or Post sends it once; a failure keeps the text and says whether it went out.
 */
export function ReReviewSheet(props: {
  pull: { id: number; title: string };
  reviewers: string[];
  draft: string;
  post: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const { pull, reviewers, draft, post, onClose } = props;
  const [text, setText] = useState(draft);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const late = useLate();
  const send = () => {
    if (posting || !text.trim()) return;
    setPosting(true);
    setError(null);
    post(text).then(onClose, (err: unknown) => {
      late(err);
      setPosting(false);
      setError(errorText(err));
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  // The sheet sits inside the author view, whose Esc goes back to the inbox and whose N and R act on the cards.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" && !posting) onClose();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send();
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !posting && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label={`Ask for re-review of !${pull.id}`} onKeyDown={onKeyDown}>
        <form onSubmit={submit}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">
              Ask for re-review of !{pull.id} {pull.title}
            </h2>
            <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            <p className="kd-sheet-note">
              {reviewers.length === 0
                ? "No one is asked to review yet, so this goes on the pull request without naming anyone."
                : `Azure DevOps tells ${reviewers.join(", ")}: the note mentions each of them, as one new comment on the pull request.`}
            </p>
            <textarea
              className="kd-sheet-message"
              aria-label="The note to the reviewers"
              // biome-ignore lint/a11y/noAutofocus: the sheet opens to write this note.
              autoFocus
              value={text}
              disabled={posting}
              onChange={(e) => setText(e.target.value)}
            />
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer className="kd-sheet-actions">
            <Button variant="primary" type="submit" kbd={modKey(isMac(), "↵")} disabled={posting || !text.trim()}>
              {posting ? "Posting…" : "Post"}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
