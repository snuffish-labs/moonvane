// What people wrote in an open entry. It draws Markdown, which the window's first paint doesn't need, so it is a chunk of
// its own.

import type { Discussion, NewComment } from "@moonvane/azure-devops/protocol";
import { type ReactNode, useCallback } from "react";
import { commentPlace, saidIn } from "../../shared/cards.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { RichText } from "../devops/item/RichText.js";
import type { Within } from "../linked.js";
import { Picture, ReadPicture } from "../parts/Picture.js";
import { WrittenOn } from "../written.js";

const pullOf = ({ organization, repositoryId, pull: id }: NewComment) => ({ organization, repositoryId, id });

type From = {
  /** Reads a picture in what someone wrote in `organization`, as a data URL. */
  picture: (organization: string, src: string) => Promise<string>;
  /** The link you came back to. */
  back: string | null;
};

/** Around what people wrote: its links open here, and its pictures show. */
function Written({ within, picture, back, children }: From & { within: Within; children: ReactNode }) {
  const { organization } = within;
  const read = useCallback((src: string) => picture(organization, src), [picture, organization]);
  return (
    <ReadPicture value={read}>
      <WrittenOn on={{ list: within }} back={back}>
        <div className="kd-needs-words">{children}</div>
      </WrittenOn>
    </ReadPicture>
  );
}

/** The comment that mentions you. */
export function Mentioned({ mention, ...from }: From & { mention: Discussion }) {
  const said = saidIn(mention);
  return (
    <Written within={{ organization: mention.organization }} {...from}>
      {said ? <RichText text={said} /> : <p>{mention.comment.text}</p>}
    </Written>
  );
}

/** A new comment that is alone on its pull request. */
export const Commented = ({ comment, ...from }: From & { comment: NewComment }) => (
  <Written within={pullOf(comment)} {...from}>
    <CommentMarkdown source={comment.text} picture={Picture} />
  </Written>
);

/** The new comments on one pull request of yours (board NY-comments): who wrote each, where and what. */
export const CommentList = ({ comments, ...from }: From & { comments: readonly [NewComment, ...NewComment[]] }) => (
  <Written within={pullOf(comments[0])} {...from}>
    <ul className="kd-needs-comments">
      {comments.map((c) => (
        <li key={`${c.thread}.${c.comment}`}>
          <p className="kd-needs-comment-from">
            {c.author} <span className="kd-needs-comment-place">{commentPlace(c) ?? "The pull request"}</span>
          </p>
          <CommentMarkdown source={c.text} picture={Picture} />
        </li>
      ))}
    </ul>
  </Written>
);
