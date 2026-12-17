import type { InboxPull } from "@kladler/azure-devops/protocol";
import type { SuggestedComment } from "@kladler/core";
import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";
import { DraftComment } from "../../ui/components/Comment.js";
import type { Spot } from "../review/ReviewView.js";
import { readHandled, suggestionKey, writeHandled } from "./handled-suggestions.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

type Options = {
  pull: InboxPull;
  /** The pull request's key, as its drafts are kept by. */
  pullKey: string;
  /** Whether the diff is read: until then nobody knows which lines show, so none goes above. */
  ready: boolean;
  /** Whether a line of the file as the pull request has it shows in the diff now. */
  isShown: (path: string, line: number) => boolean;
  /** Adds a suggestion, as Claude wrote it or as you edited it, to your drafts. */
  onAdd: (comment: SuggestedComment) => void;
  onError: (message: string) => void;
};

/**
 * Claude's suggested comments from its first read of this push (plan M3 T4b), as dashed drafts only you see: under
 * their line, or above the files when the diff doesn't show it. Each one is added to your drafts (A), edited first (E)
 * or discarded (X); N goes to the next. Handled ones don't come back for this push.
 */
export function useSuggestions({ pull, pullKey, ready, isShown, onAdd, onError }: Options) {
  const at = `${pullKey}@${pull.head}`;
  const [handled, setHandledNow] = useState<Set<string>>(() => new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only for another pull request or push.
  useEffect(() => {
    try {
      setHandledNow(readHandled(at));
    } catch (err) {
      onError(`Couldn't read which suggestions you handled: ${errorText(err)}`);
    }
  }, [at]);

  const offered =
    pull.firstRead?.state === "read" ? pull.firstRead.read.comments.filter((c) => !handled.has(suggestionKey(c))) : [];
  const handle = (c: SuggestedComment) => {
    const next = new Set(handled).add(suggestionKey(c));
    try {
      writeHandled(at, next);
    } catch (err) {
      onError(`Couldn't keep which suggestions you handled: ${errorText(err)}`);
    }
    setHandledNow(next);
    setEditing(null);
  };
  const add = (c: SuggestedComment) => {
    const text = editing?.key === suggestionKey(c) ? editing.text.trim() : c.text;
    if (!text) return;
    onAdd({ ...c, text });
    handle(c);
  };
  const edit = (c: SuggestedComment) => setEditing({ key: suggestionKey(c), text: c.text });

  const card = (c: SuggestedComment, where: boolean) => {
    const key = suggestionKey(c);
    const text = editing?.key === key ? editing.text : null;
    return (
      <div
        key={key}
        className="kd-review-suggestion"
        data-suggestion={key}
        data-current={current === key}
        tabIndex={-1}
      >
        <DraftComment onAdd={() => add(c)} onEdit={() => edit(c)} onDiscard={() => handle(c)}>
          {where && (
            <p className="kd-review-thread-where">
              {c.path}, line {c.line}
            </p>
          )}
          {text === null ? (
            <p className="kd-review-comment">{c.text}</p>
          ) : (
            <textarea
              className="kd-review-input"
              aria-label={`Edit the suggestion on ${c.path} line ${c.line}`}
              // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to edit in it.
              autoFocus
              value={text}
              onChange={(e) => setEditing({ key, text: e.target.value })}
              onKeyDown={(e) => {
                // The review's own keys (A, E, X, N, V) are letters typed here.
                e.stopPropagation();
                if (e.key === "Escape") setEditing(null);
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  add(c);
                }
              }}
            />
          )}
        </DraftComment>
      </div>
    );
  };

  const inline = (spot: Spot): ReactNode =>
    spot.removed
      ? null
      : offered.filter((c) => c.path === spot.path && c.line === spot.line).map((c) => card(c, false));
  const rest = ready ? offered.filter((c) => !isShown(c.path, c.line)) : [];
  const above: ReactNode = rest.length > 0 && (
    <section className="kd-review-conversation" aria-label="Claude's other suggestions">
      {rest.map((c) => card(c, true))}
    </section>
  );

  /** The suggestion the focus is in, else the current one; -1 for neither. */
  const indexOf = (target: Element) => {
    const inFocus = target.closest("[data-suggestion]")?.getAttribute("data-suggestion") ?? current;
    return offered.findIndex((c) => suggestionKey(c) === inFocus);
  };
  /** N: the next suggestion becomes current and takes the focus. */
  const next = (target: Element) => {
    const c = offered[(indexOf(target) + 1) % offered.length];
    const key = c ? suggestionKey(c) : null;
    setCurrent(key);
    const cards = target.closest(".kd-review")?.querySelectorAll<HTMLElement>("[data-suggestion]") ?? [];
    [...cards].find((el) => el.dataset.suggestion === key)?.focus();
  };
  const ACTIONS: Record<string, (c: SuggestedComment) => void> = { a: add, e: edit, x: handle };

  /**
   * The review's keys with A, E, X (on the suggestion the focus is in, else the current one, else the first) and N
   * before them, while there are suggestions.
   */
  const keys = (inner: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const action = ACTIONS[key];
    const c = offered[Math.max(indexOf(e.target as Element), 0)];
    // Letters typed in a box (your own comment, Post's sheet) are text, not keys.
    const typing = (e.target as Element).closest("input, textarea, [contenteditable]") !== null;
    const plain = !(typing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
    if (plain && c && key === "n") next(e.target as Element);
    else if (plain && c && action) action(c);
    else return inner(e);
    e.preventDefault();
  };

  return { inline, above, keys, left: offered.length, paths: new Set(offered.map((c) => c.path)) };
}
