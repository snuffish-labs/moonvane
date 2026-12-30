// The findings' part of a pull request's review (plan RV2): whether it has their tab, and the list and the tab
// themselves over what the suggestions hold of each finding.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type RefObject, useEffect, useState } from "react";
import type { Place } from "../review/Diffs.js";
import { FindingsList, handledWords } from "./FindingsList.js";
import { FindingsTab } from "./FindingsTab.js";
import { type FoundComment, useReports } from "./findings.js";
import type { useSuggestions } from "./Suggestions.js";
import type { ReviewTab } from "./Threads.js";
import type { Walkthrough } from "./Walkthrough.js";

/** The review's tabs in the order they show, which ⇥ and ⇧⇥ step through. */
const REVIEW_TABS: readonly ReviewTab[] = ["overview", "files", "findings", "threads", "iterations"];

/** The reports on the pull request, and the tabs: Findings only while there is one, else Overview shows for it. */
export function useReported(pull: InboxPull, asked: ReviewTab) {
  const { reports, found } = useReports(pull);
  const tabs = reports.length === 0 ? REVIEW_TABS.filter((t) => t !== "findings") : REVIEW_TABS;
  return { reports, found, tabs, tab: tabs.includes(asked) ? asked : ("overview" as const) };
}

export function useFindings(props: {
  pull: InboxPull;
  reported: ReturnType<typeof useReported>;
  suggestions: ReturnType<typeof useSuggestions>;
  root: RefObject<HTMLElement | null>;
  /** The read of the changes. `stale`: what shows is what was asked for before, while this is still being read. */
  diff: { state: "loading" | "ready" | "error"; stale: boolean; files: readonly FileDiff[] };
  now: number;
  goTo: (place: Place) => void;
  /** Puts away the list where it lies over the diffs, in a narrow review. */
  closeList: () => void;
  onTab: (tab: ReviewTab) => void;
}) {
  const { pull, reported, suggestions, root, diff, now, goTo, closeList, onTab } = props;
  const { reports, found, tab } = reported;
  const isLoading = diff.stale || diff.state === "loading";
  // Whether they stand in the file list's place, and one the tab opened in Files, shown once Files draws it.
  const [isListed, setListed] = useState(false);
  const [leadsTo, setLeadsTo] = useState<FoundComment | null>(null);
  const handled = found.length - suggestions.foundLeft;
  /** One that is left shows on its line, or above the files where the diff doesn't show it; a handled one's line does. */
  const show = (c: FoundComment, from: Element) => {
    closeList();
    if (suggestions.answerOf(c) === null) suggestions.show(c, from);
    else goTo({ path: c.path, line: suggestions.isOld(c) ? null : c.line });
  };
  useEffect(() => {
    if (tab !== "files" || isLoading || leadsTo === null || root.current === null) return;
    show(leadsTo, root.current);
    setLeadsTo(null);
  });
  const list: Parameters<typeof Walkthrough>[0]["findings"] =
    found.length === 0
      ? null
      : {
          count: found.length,
          on: isListed,
          onShow: () => setListed(true),
          list: (order) => (
            <FindingsList
              {...{ reports, found, handled, order }}
              handling={suggestions}
              current={suggestions.current}
              onPick={show}
              onReport={() => onTab("findings")}
            />
          ),
        };
  return {
    list,
    hideList: () => setListed(false),
    /** The suggestions' keys; the tab has them itself, for the finding it shows. */
    suggestionKeys: tab === "findings" ? <K,>(inner: K) => inner : suggestions.keys,
    /** How far you are, in the header, and the report: null on another tab. */
    progress:
      tab === "findings" ? <span className="kd-pull-progress">{handledWords(handled, found.length)}</span> : null,
    report:
      tab === "findings" ? (
        <FindingsTab
          {...{ pull, reports, found, now }}
          files={isLoading || diff.state === "error" ? null : diff.files}
          handling={suggestions}
          first={suggestions.current}
          onFiles={(c) => {
            setListed(true);
            onTab("files");
            setLeadsTo(c);
          }}
        />
      ) : null,
  };
}
