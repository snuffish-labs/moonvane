// What stands under a pull request's changes in zen mode (plan ZM3, board ZM-end): the way on, then the end with Finish review.

import type { SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { isMac, modKey } from "../keys.js";
import { lastLine } from "../review/comments.js";
import { ZenEndPage } from "../review/ZenEndPage.js";
import { ZenNext } from "../review/ZenStage.js";
import type { useZen } from "../review/zen.js";
import { endRows } from "../review/zen-end.js";
import type { PullDraft } from "./drafts.js";
import type { useSuggestions } from "./Suggestions.js";

const suggestionWords = (n: number) =>
  n === 1 ? "One suggestion has no answer yet." : `${n} suggestions have no answer yet.`;
const draftWords = (n: number) => (n === 1 ? "One comment is ready to send." : `${n} comments are ready to send.`);

type Zen = ReturnType<typeof useZen>;

/** What stands under the files in zen mode: the way on, or the end page with `others`, what has no line in the diff. */
export function ZenBelow(props: {
  zen: Pick<Zen, "atEnd" | "alone" | "stops" | "index" | "isRead" | "onNext" | "onGo">;
  files: readonly FileDiff[];
  /** Your drafts on lines the files show, and your replies. */
  drafts: readonly PullDraft[];
  suggestions: Pick<ReturnType<typeof useSuggestions>, "placed" | "discarded" | "left" | "next">;
  others: ReactNode;
  /** How many of your drafts Finish review sends. */
  ready: number;
  viewed: string;
  onFinish: () => void;
}) {
  const { zen, files, drafts, suggestions, others, ready, viewed, onFinish } = props;
  const chips = useKeys();
  if (!zen.atEnd) return <ZenNext {...zen} files={files} />;
  const asOn = (c: SuggestedComment) => ({ path: c.path, line: c.line, removed: false });
  const rows = endRows(zen.stops, files, {
    // A comment on several lines stands under the last of them.
    drafts: drafts.map((d) => ({ ...d, line: lastLine(d) })),
    waiting: suggestions.placed.map(asOn),
    discarded: suggestions.discarded.map(asOn),
    isRead: zen.isRead,
  });
  const { left } = suggestions;
  const says = [left > 0 && suggestionWords(left), ready > 0 && draftWords(ready)].filter(Boolean);
  return (
    <>
      <ZenEndPage
        rows={rows}
        alone={zen.alone}
        says={says.length > 0 ? says.join(" ") : "Nothing waits for an answer."}
        onGo={zen.onGo}
      >
        <Button variant="primary" kbd={modKey(isMac(), "↵", true)} onClick={onFinish}>
          Finish review
        </Button>
        {left > 0 && (
          <Button
            variant="secondary"
            kbd={chips("pull.nextSuggestion")}
            onClick={(e) => suggestions.next(e.currentTarget)}
          >
            {left === 1 ? "Go to the suggestion" : "Go to the next suggestion"}
          </Button>
        )}
        <span>{viewed}</span>
      </ZenEndPage>
      {others}
    </>
  );
}
