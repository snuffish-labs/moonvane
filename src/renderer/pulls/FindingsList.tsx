// The findings of review skills on a pull request as rows, by how serious they are (plan RV2): in the file list's place
// beside the code (board RV-list), and down the side of the Findings tab (board RV-report).

import { SEVERITIES } from "@moonvane/core/protocol";
import { type ReactNode, useState } from "react";
import type { ReviewReport } from "../../shared/findings.js";
import { Button } from "../../ui/components/Button.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { HelpMark } from "../help/HelpMark.js";
import { SeverityTag } from "../parts/SeverityTag.js";
import { ListFilter } from "../review/FileFilter.js";
import { sureOf } from "../review/Finding.js";
import { type GroupedRow, GroupedRows } from "../review/GroupedRows.js";
import type { FoundComment } from "./findings.js";
import { suggestionKey } from "./handled-suggestions.js";
import type { Answer, useSuggestions } from "./Suggestions.js";
import { placeOf } from "./Threads.js";

/** What the list and the tab need of the suggestions, which hold what you did with each finding. */
export type Handling = Pick<ReturnType<typeof useSuggestions>, "answerOf" | "open">;

const ANSWERS: Record<Answer, string> = { added: "Added", discarded: "Discarded" };

/** Every finding under its seriousness, with what the review was sure of, or what you did with it. */
export function FindingRows(props: {
  found: readonly FoundComment[];
  handling: Handling;
  /** The key of the finding shown or gone to last. */
  current: string | null;
  onPick: (c: FoundComment, from: Element) => void;
  /** The way to its line, where picking a finding only shows it. */
  onFiles?: (c: FoundComment) => void;
}) {
  const { found, handling, current, onPick, onFiles } = props;
  const chips = useKeys();
  // Its keys act on the current one, so only its menu shows them.
  const menuOf = (c: FoundComment): MenuAction[][] => {
    const { acts } = handling.open(c);
    const key = (keys: string) => (suggestionKey(c) === current ? { keys } : {});
    const answer: MenuAction[] =
      handling.answerOf(c) === null
        ? [
            { label: "Add to my review", ...key(chips("pull.addSuggestion")), onSelect: acts.onAdd },
            { label: "Discard", ...key(chips("pull.discard")), onSelect: acts.onDiscard },
          ]
        : [];
    const way: MenuAction[] = onFiles ? [{ label: "Open in Files", ...key("↵"), onSelect: () => onFiles(c) }] : [];
    return [answer, way].filter((group) => group.length > 0);
  };
  const rowOf = (c: FoundComment): GroupedRow => {
    const answer = handling.answerOf(c);
    return {
      key: suggestionKey(c),
      title: c.finding.title,
      path: c.path,
      place: placeOf(c.path, c.line),
      end: answer ? ANSWERS[answer] : `${c.twin ? "By both · " : ""}${sureOf(c.finding)}`,
      at: `line ${c.line}`,
      isDone: answer !== null,
      menu: menuOf(c),
      onPick: (from) => onPick(c, from),
    };
  };
  const groups = SEVERITIES.map((s) => ({
    key: s,
    head: <SeverityTag of={s} />,
    rows: found.filter((c) => c.finding.severity === s).map(rowOf),
  }));
  return <GroupedRows {...{ groups, current }} picksOnMove={onFiles !== undefined} />;
}

const byWhom = (reports: readonly ReviewReport[]) => reports.map((r) => r.by).join(", ");

/** The findings in the file list's place: how many you have handled, a filter, and the rows (board RV-list). */
export function FindingsList(props: {
  reports: readonly ReviewReport[];
  found: readonly FoundComment[];
  handling: Handling;
  handled: number;
  current: string | null;
  onPick: (c: FoundComment, from: Element) => void;
  onReport: () => void;
  /** The switch between this list and the files, at its top. */
  order: ReactNode;
}) {
  const { reports, found, handling, handled, current, onPick, onReport, order } = props;
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const shown = found.filter((c) => `${c.finding.title} ${c.path}:${c.line}`.toLowerCase().includes(query));
  return (
    <>
      <div className="kd-review-files-head">
        {order}
        <p className="kd-review-progress-line">
          <span>
            {handledWords(handled, found.length)}
            <HelpMark part="review.findings" />
          </span>
          <span className="kd-listed-from" title={byWhom(reports)}>
            from {byWhom(reports)}
          </span>
        </p>
        <progress className="kd-review-progress" aria-label="Findings handled" value={handled} max={found.length} />
        <ListFilter label="Filter findings" text={text} onText={setText} first=".kd-listed-row" />
      </div>
      <div className="kd-review-files-list">
        <FindingRows {...{ found: shown, handling, current, onPick }} />
        {shown.length === 0 && (
          <div className="kd-tree-empty">
            <span>No finding matches “{text.trim()}”.</span>
            <Button variant="secondary" onClick={() => setText("")}>
              Clear filter
            </Button>
          </div>
        )}
      </div>
      <p className="kd-review-files-foot">
        <button type="button" onClick={onReport}>
          Open the full report
        </button>
      </p>
    </>
  );
}

/** How many findings you have added or discarded. */
export const handledWords = (handled: number, all: number) => `${handled} of ${all} handled`;
