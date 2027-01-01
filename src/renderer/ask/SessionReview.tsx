// A session's Review with a session to ask (AQ3): a question about its lines is a turn in the session's own chat, and
// shows in a box under them. Loaded with Review, not with the window.

import type { ComponentProps } from "react";
import { CommentMarkdown } from "../chat/Markdown.js";
import { DraftLook } from "../review/Drafts.js";
import { ReviewView } from "../review/ReviewView.js";
import type { SessionClient } from "../session/session-client.js";
import { AskUnder } from "./AskUnder.js";
import { useOwnReviewsPanel } from "./own-reviews-panel.js";

type Props = Omit<ComponentProps<typeof ReviewView>, "askBox" | "reviews"> & {
  claude: SessionClient;
  /** Its process isn't running, so nothing can be asked. */
  stopped: boolean;
};

const drawn = (words: string) => <CommentMarkdown source={words} />;

export function SessionReview({ claude, stopped, ...review }: Props) {
  const { sessionId, link, own } = review;
  const reviews = useOwnReviewsPanel({ sessionId, link, reviews: own?.reviews, claude });
  return (
    <DraftLook value={drawn}>
      <ReviewView
        {...review}
        // They run beside the session, which a server has none of yet.
        {...(reviews && !review.there && { reviews })}
        askBox={(box) => <AskUnder {...box} claude={claude} stopped={stopped} onChat={review.onChat} />}
      />
    </DraftLook>
  );
}
