// A session's Review with a session to ask (AQ3): a question about its lines is a turn in the session's own chat, and
// shows in a box under them. Loaded with Review, not with the window.

import type { ComponentProps } from "react";
import { CommentMarkdown } from "../chat/Markdown.js";
import { DraftLook } from "../review/Drafts.js";
import { ReviewView } from "../review/ReviewView.js";
import type { SessionClient } from "../session/session-client.js";
import { AskUnder } from "./AskUnder.js";

type Props = Omit<ComponentProps<typeof ReviewView>, "askBox"> & {
  claude: SessionClient;
  /** Its process isn't running, so nothing can be asked. */
  stopped: boolean;
};

const drawn = (words: string) => <CommentMarkdown source={words} />;

export function SessionReview({ claude, stopped, ...review }: Props) {
  return (
    <DraftLook value={drawn}>
      <ReviewView
        {...review}
        askBox={(box) => <AskUnder {...box} claude={claude} stopped={stopped} onChat={review.onChat} />}
      />
    </DraftLook>
  );
}
