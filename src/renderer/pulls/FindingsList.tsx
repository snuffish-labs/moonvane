// The findings of review skills on a pull request as rows, by how serious they are (plan RV2): in the file list's place
// beside the code (board RV-list), and down the side of the Findings tab (board RV-report).

import { SEVERITIES } from "@moonvane/core/protocol";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ReviewReport } from "../../shared/findings.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { SeverityTag, sureOf } from "./Finding.js";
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
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another current finding is why it scrolls.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step === undefined || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(".kd-finding-row") ?? [])];
    const next = rows[rows.indexOf(document.activeElement as HTMLElement) + step];
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
    // Where picking only shows it, the row you are on is the one shown, which the keys act on.
    if (onFiles) next.click();
  };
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
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ↑ and ↓ between its rows, which are buttons
    <div ref={list} className="kd-findings" onKeyDown={onKeyDown}>
      {SEVERITIES.map((s) => {
        const group = found.filter((c) => c.finding.severity === s);
        return (
          group.length > 0 && (
            <section key={s}>
              <h3 className="kd-findings-group">
                <SeverityTag of={s} />
                {group.length}
              </h3>
              <ul>
                {group.map((c) => {
                  const answer = handling.answerOf(c);
                  const isCurrent = suggestionKey(c) === current;
                  const row = (
                    <button
                      type="button"
                      className="kd-finding-row"
                      aria-current={isCurrent || undefined}
                      data-finding={suggestionKey(c)}
                      data-handled={answer !== null || undefined}
                      onClick={(e) => onPick(c, e.currentTarget)}
                    >
                      {c.finding.title}
                      <span className="kd-finding-where">
                        <span title={c.path}>{placeOf(c.path, c.line)}</span>
                        <span className="kd-finding-sure">{answer ? ANSWERS[answer] : sureOf(c.finding)}</span>
                      </span>
                    </button>
                  );
                  const groups = menuOf(c);
                  return (
                    <li key={suggestionKey(c)}>
                      {groups.length === 0 ? (
                        row
                      ) : (
                        <ContextMenu
                          className="kd-finding-menu"
                          top={{ kind: "title", title: c.path, at: `line ${c.line}` }}
                          groups={groups}
                        >
                          {row}
                        </ContextMenu>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })}
    </div>
  );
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
  const chips = useKeys();
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const query = text.trim().toLowerCase();
  const shown = found.filter((c) => `${c.finding.title} ${c.path}:${c.line}`.toLowerCase().includes(query));
  const firstRow = () => list.current?.querySelector<HTMLElement>(".kd-finding-row");
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => firstRow()?.focus(),
      Enter: () => firstRow()?.click(),
      ...(text !== "" && { Escape: () => setText("") }),
    };
    const act = keys[e.key];
    if (!act || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    // Esc here is the filter's, not the review's around it.
    e.stopPropagation();
    act();
  };
  return (
    <>
      <div className="kd-review-files-head">
        {order}
        <p className="kd-review-progress-line">
          <span>{handledWords(handled, found.length)}</span>
          <span className="kd-finding-from" title={byWhom(reports)}>
            from {byWhom(reports)}
          </span>
        </p>
        <progress className="kd-review-progress" aria-label="Findings handled" value={handled} max={found.length} />
        <label className="kd-review-filter">
          <input
            type="search"
            aria-label="Filter findings"
            placeholder="Filter findings"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <Kbd keys={chips("review.filter")} />
        </label>
      </div>
      <div ref={list} className="kd-review-files-list">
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
