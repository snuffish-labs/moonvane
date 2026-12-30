import type { MouseEvent, ReactNode } from "react";
import { useKeys } from "../../renderer/bound-keys.js";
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
  /** What it is, instead of "Suggested comment": a finding says how serious it is and what is wrong. */
  head?: ReactNode;
  children: ReactNode;
  onAdd: () => void;
  onEdit: () => void;
  onDiscard: () => void;
}

/** Anything Claude wrote for you to send. Only you see it until you add it. */
export function DraftComment({ head, children, onAdd, onEdit, onDiscard }: DraftCommentProps) {
  return (
    <article className="kd-comment kd-draft">
      <header className="kd-draft-head">
        <Spark size={12} />
        {head ?? (
          <>
            Suggested comment
            <span className="kd-draft-note">· draft, only you see it</span>
          </>
        )}
      </header>
      {children}
      <DraftActs add="primary" {...{ onAdd, onEdit, onDiscard }} />
    </article>
  );
}

/** What you do with a suggestion. `add` is how its first button looks: secondary where the view has a primary one. */
export function DraftActs(props: Omit<DraftCommentProps, "children" | "head"> & { add: "primary" | "secondary" }) {
  const chips = useKeys();
  return (
    <footer className="kd-draft-foot">
      <Button variant={props.add} kbd={chips("pull.addSuggestion")} onClick={props.onAdd}>
        Add to my review
      </Button>
      <Button variant="secondary" kbd={chips("pull.editSuggestion")} onClick={props.onEdit}>
        Edit
      </Button>
      <Button variant="quiet" kbd={chips("pull.discard")} onClick={props.onDiscard}>
        Discard
      </Button>
    </footer>
  );
}

/** A draft comment folded to one line: that Claude suggests something, and the start of what. A click opens it. */
export function FoldedDraft({
  head = <b>Suggested comment</b>,
  text,
  onOpen,
}: {
  head?: ReactNode;
  text: string;
  onOpen: (e: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <button type="button" className="kd-draft-folded" aria-expanded={false} onClick={onOpen}>
      <Spark size={12} />
      {head}
      <span className="kd-draft-start">{text}</span>
    </button>
  );
}
