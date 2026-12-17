import type { ReactNode } from "react";
import { Button } from "./Button.js";
import { Spark } from "./Spark.js";

/** A posted comment in a review thread. */
export function Comment({ author, when, children }: { author: string; when: string; children: ReactNode }) {
  return (
    <article className="kd-comment">
      <header className="kd-comment-head">
        {author} · {when}
      </header>
      {children}
    </article>
  );
}

interface DraftCommentProps {
  children: ReactNode;
  onAdd: () => void;
  onEdit: () => void;
  onDiscard: () => void;
}

/** Anything Claude wrote for you to send. Only you see it until you add it. */
export function DraftComment({ children, onAdd, onEdit, onDiscard }: DraftCommentProps) {
  return (
    <article className="kd-comment kd-draft">
      <header className="kd-draft-head">
        <Spark size={12} />
        Suggested comment · draft, only you see it
      </header>
      {children}
      <footer className="kd-draft-foot">
        <Button variant="primary" kbd="A" onClick={onAdd}>
          Add to my review
        </Button>
        <Button variant="secondary" kbd="E" onClick={onEdit}>
          Edit
        </Button>
        <Button variant="quiet" kbd="X" onClick={onDiscard}>
          Discard
        </Button>
      </footer>
    </article>
  );
}
