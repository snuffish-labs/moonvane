// The end of zen mode (plan ZM3, board ZM-end): every change with what you did there, what still waits, and Finish review.

import type { SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { isMac, modKey } from "../keys.js";
import { lastLine } from "../review/comments.js";
import { ZenNext } from "../review/ZenStage.js";
import type { useZen } from "../review/zen.js";
import { type Stop, stopKey } from "../review/zen-stops.js";
import type { PullDraft } from "./drafts.js";
import type { useSuggestions } from "./Suggestions.js";
import { type EndRow, endRows } from "./zen-end.js";

const suggestionWords = (n: number) =>
  n === 1 ? "One suggestion has no answer yet." : `${n} suggestions have no answer yet.`;
const draftWords = (n: number) => (n === 1 ? "One comment is ready to send." : `${n} comments are ready to send.`);

function ZenEndPage(props: {
  rows: EndRow[];
  /** Claude's suggestions without an answer, and your drafts, in the whole review. */
  suggestions: number;
  drafts: number;
  viewed: string;
  /** Only the changes with open threads were read. */
  alone: boolean;
  onGo: (stop: Stop) => void;
  onSuggestion: (from: Element) => void;
  onFinish: () => void;
}) {
  const { rows, suggestions, drafts, viewed, alone, onGo, onSuggestion, onFinish } = props;
  const chips = useKeys();
  const left = rows.filter((r) => !r.isRead).length;
  const which = `${rows.length === 1 ? "change" : "changes"}${alone ? " with open threads" : ""}`;
  const all = rows.length === 1 ? "the one" : `all ${rows.length}`;
  const says = [suggestions > 0 && suggestionWords(suggestions), drafts > 0 && draftWords(drafts)].filter(Boolean);
  return (
    // Focusable: it takes the focus as it shows, so the review's keys go on from it.
    <section className="kd-zen-end" aria-label="The end of the changes" tabIndex={-1}>
      <header className="kd-zen-chapter">
        <h2>
          {left === 0
            ? `You have read ${all} ${which}`
            : `You have read ${rows.length - left} of ${rows.length} ${which}`}
        </h2>
        <p className="kd-zen-story">{says.length > 0 ? says.join(" ") : "Nothing waits for an answer."}</p>
      </header>
      <ul>
        {rows.map(({ stop, lines, says, waits }) => (
          <li key={stopKey(stop)} data-waits={waits || undefined}>
            <span className="kd-zen-end-mark" aria-hidden="true">
              {waits ? "●" : "✓"}
            </span>
            <button type="button" onClick={() => onGo(stop)}>
              <b>{stop.path.slice(stop.path.lastIndexOf("/") + 1)}</b>
              {lines && ` · ${lines}`}
            </button>
            <span className="kd-zen-end-says">{says}</span>
          </li>
        ))}
      </ul>
      <p className="kd-zen-next">
        <Button variant="primary" kbd={modKey(isMac(), "↵", true)} onClick={onFinish}>
          Finish review
        </Button>
        {suggestions > 0 && (
          <Button variant="secondary" kbd={chips("pull.nextSuggestion")} onClick={(e) => onSuggestion(e.currentTarget)}>
            {suggestions === 1 ? "Go to the suggestion" : "Go to the next suggestion"}
          </Button>
        )}
        <span>{viewed}</span>
      </p>
    </section>
  );
}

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
  if (!zen.atEnd) return <ZenNext {...zen} files={files} />;
  const asOn = (c: SuggestedComment) => ({ path: c.path, line: c.line, removed: false });
  const rows = endRows(zen.stops, files, {
    // A comment on several lines stands under the last of them.
    drafts: drafts.map((d) => ({ ...d, line: lastLine(d) })),
    waiting: suggestions.placed.map(asOn),
    discarded: suggestions.discarded.map(asOn),
    isRead: zen.isRead,
  });
  return (
    <>
      <ZenEndPage
        {...{ rows, viewed, onFinish }}
        suggestions={suggestions.left}
        drafts={ready}
        alone={zen.alone}
        onGo={zen.onGo}
        onSuggestion={suggestions.next}
      />
      {others}
    </>
  );
}
