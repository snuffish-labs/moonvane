import type { NewComment } from "@moonvane/azure-devops/protocol";
import type { ReactNode } from "react";
import { commentPlace } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";

/**
 * An open entry that is answered elsewhere (board needs-you, plan DO8): where it stands, what is new in the words of who
 * said it, and the way there. Only a mention can be set aside; the others leave once you have looked.
 */
export function SaidView(props: {
  note: string | null;
  said: string;
  /** What it stands for, one by one, under what is new. */
  children?: ReactNode;
  /** What the way there is called. */
  way: string;
  mac: boolean;
  onOpen: () => void;
  onNotNow?: () => void;
  skip: (() => void) | null;
}) {
  const { note, said, children, way, mac, onOpen, onNotNow, skip } = props;
  const chips = useKeys(mac);
  return (
    <>
      {note !== null && <p className="kd-card-note">{note}</p>}
      <h2 className="kd-needs-said-to-you">{said}</h2>
      {children}
      <div className="kd-needs-actions" data-spread="">
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          {way}
        </Button>
        <span>
          {onNotNow && (
            <Button variant="secondary" kbd={chips("queue.notNow")} onClick={onNotNow}>
              Not now
            </Button>
          )}
          {skip && (
            <Button variant="secondary" kbd={chips("queue.skip")} onClick={skip}>
              Skip
            </Button>
          )}
        </span>
      </div>
    </>
  );
}

/** The new comments on one pull request of yours (board NY-comments): where each is, who wrote it and what. */
export function CommentList({ comments }: { comments: readonly NewComment[] }) {
  return (
    <ul className="kd-needs-comments">
      {comments.map((c) => (
        <li key={`${c.thread}.${c.comment}`}>
          <span className="kd-needs-comment-place">{commentPlace(c) ?? "The pull request"}</span>
          <span className="kd-needs-comment-author">{c.author}</span>
          <span>{c.text}</span>
        </li>
      ))}
    </ul>
  );
}
