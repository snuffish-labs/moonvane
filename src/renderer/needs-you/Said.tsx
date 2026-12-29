import type { Discussion, NewComment } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useCallback } from "react";
import { commentPlace, saidIn } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { ReadPicture, RichText } from "../devops/item/RichText.js";
import { WrittenOn } from "../written.js";

/**
 * An open entry that is answered elsewhere (board needs-you, plan DO8): what it is about, who it is from, what is new,
 * and the way there. Only a mention can be set aside; the others leave once you have looked.
 */
export function SaidView(props: {
  title: string;
  from: string | null;
  /** What was written, as its author wrote it. */
  children?: ReactNode;
  /** What the way there is called. */
  way: string;
  mac: boolean;
  onOpen: () => void;
  onNotNow?: () => void;
  skip: (() => void) | null;
}) {
  const { title, from, children, way, mac, onOpen, onNotNow, skip } = props;
  const chips = useKeys(mac);
  return (
    <>
      <h2 className="kd-needs-said-to-you">{title}</h2>
      {from !== null && <p className="kd-card-note">{from}</p>}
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

/** Around what people wrote: its links open here, and `back` is the one you came back to. */
const Written = ({ back, children }: { back: string | null; children: ReactNode }) => (
  <WrittenOn on={{ list: true }} back={back}>
    <div className="kd-needs-words">{children}</div>
  </WrittenOn>
);

/** The comment that mentions you. */
export function Mentioned(props: {
  mention: Discussion;
  picture: (organization: string, src: string) => Promise<string>;
  back: string | null;
}) {
  const { mention, picture, back } = props;
  const { organization } = mention;
  const said = saidIn(mention);
  const read = useCallback((src: string) => picture(organization, src), [picture, organization]);
  return (
    <ReadPicture value={read}>
      <Written back={back}>{said ? <RichText text={said} /> : <p>{mention.comment.text}</p>}</Written>
    </ReadPicture>
  );
}

/** A new comment that is alone on its pull request. */
export const Commented = ({ comment, back }: { comment: NewComment; back: string | null }) => (
  <Written back={back}>
    <CommentMarkdown source={comment.text} />
  </Written>
);

/** The new comments on one pull request of yours (board NY-comments): where each is, who wrote it and what. */
export const CommentList = ({ comments, back }: { comments: readonly NewComment[]; back: string | null }) => (
  <Written back={back}>
    <ul className="kd-needs-comments">
      {comments.map((c) => (
        <li key={`${c.thread}.${c.comment}`}>
          <span className="kd-needs-comment-place">{commentPlace(c) ?? "The pull request"}</span>
          <span className="kd-needs-comment-author">{c.author}</span>
          <CommentMarkdown source={c.text} />
        </li>
      ))}
    </ul>
  </Written>
);
