// Ask for re-review (plan M6, YP7): a note to every reviewer of your own pull request, sent only on Post.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { numberOf, onGitHub } from "./host.js";
import { useLate } from "./refused.js";

/** Who is told, and how. A bot on GitHub reviews by itself, and nobody can ask it. */
function whoHears(pull: Pick<InboxPull, "repositoryId" | "reviewers">): string {
  const names = pull.reviewers.filter((r) => !r.bot).map((r) => r.name);
  if (names.length === 0)
    return "No one is asked to review yet, so this goes on the pull request without naming anyone.";
  return onGitHub(pull)
    ? `GitHub asks ${names.join(", ")} for a new review, and the note goes on the pull request as one new comment.`
    : `Azure DevOps tells ${names.join(", ")}: the note mentions each of them, as one new comment on the pull request.`;
}

/**
 * Mounted while open. `draft` is MoonVane's first take on the note; Azure DevOps mentions every reviewer ahead
 * of it, and GitHub asks each of them for a new review, so each is told. ⌘↵ or Post sends it once; a failure keeps the text and says whether it went out.
 */
export function ReReviewSheet(props: {
  pull: Pick<InboxPull, "repositoryId" | "id" | "title" | "reviewers">;
  draft: string;
  post: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const { pull, draft, post, onClose } = props;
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
      <DialogContent className="kd-sheet" aria-label={`Ask for re-review of ${numberOf(pull)}`} onKeyDown={onKeyDown}>
        <form onSubmit={submit}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">
              Ask for re-review of {numberOf(pull)} {pull.title}
            </h2>
            <Button variant="quiet" kbd="Esc" disabled={posting} onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            <p className="kd-sheet-note">{whoHears(pull)}</p>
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
