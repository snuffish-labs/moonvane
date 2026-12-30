// What people wrote in an open entry. It draws Markdown, which the window's first paint doesn't need, so it is a chunk of
// its own.

import type { Discussion, NewComment } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useCallback } from "react";
import { commentPlace, saidIn } from "../../shared/cards.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { ReadPicture, RichText } from "../devops/item/RichText.js";
import type { Within } from "../linked.js";
import { WrittenOn } from "../written.js";

const pullOf = ({ organization, repositoryId, pull: id }: NewComment) => ({ organization, repositoryId, id });

/** Around what people wrote: its links open here, and `back` is the one you came back to. */
const Written = ({ within, back, children }: { within: Within; back: string | null; children: ReactNode }) => (
  <WrittenOn on={{ list: within }} back={back}>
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
      <Written within={{ organization }} back={back}>
        {said ? <RichText text={said} /> : <p>{mention.comment.text}</p>}
      </Written>
    </ReadPicture>
  );
}

/** A new comment that is alone on its pull request. */
export const Commented = ({ comment, back }: { comment: NewComment; back: string | null }) => (
  <Written within={pullOf(comment)} back={back}>
    <CommentMarkdown source={comment.text} />
  </Written>
);

/** The new comments on one pull request of yours (board NY-comments): who wrote each, where and what. */
export const CommentList = ({
  comments,
  back,
}: {
  comments: readonly [NewComment, ...NewComment[]];
  back: string | null;
}) => (
  <Written within={pullOf(comments[0])} back={back}>
    <ul className="kd-needs-comments">
      {comments.map((c) => (
        <li key={`${c.thread}.${c.comment}`}>
          <p className="kd-needs-comment-from">
            {c.author} <span className="kd-needs-comment-place">{commentPlace(c) ?? "The pull request"}</span>
          </p>
          <CommentMarkdown source={c.text} />
        </li>
      ))}
    </ul>
  </Written>
);
