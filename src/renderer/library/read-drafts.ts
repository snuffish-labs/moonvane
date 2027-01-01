// Your template drafts as the window shows them (plan LB11): what each is called, how far it has come, and what it
// has drawn so far, read again as they change.

import { useCallback, useEffect, useRef, useState } from "react";
import type { TemplateDraftsBridge } from "../../shared/ipc.js";
import type { DraftDrawn, TemplateDraft } from "../../shared/templates.js";
import { agoOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { fuzzyMatches } from "../fuzzy.js";
import { problemText } from "./shelves.js";

/** What a draft without a surface is called: as much of what you asked for as names it. */
const MOST = 60;

/** A draft's title is its surface's, or its template's for a change, and before it has one the first line of what you asked for. */
export function draftTitle({ title, asked }: Pick<TemplateDraft, "title" | "asked">): string {
  if (title !== null && title.trim() !== "") return title;
  const first = asked.trim().split("\n")[0] ?? "";
  if (first === "") return "A draft";
  return first.length > MOST ? `${first.slice(0, MOST - 1).trimEnd()}…` : first;
}

/** There is nothing of yours in it to come back to: nothing was said or drawn yet, or a template is as it was. */
export const isBlank = ({ asked, drawn, of, untouched, problem }: TemplateDraft): boolean =>
  // One whose file can't be read lists with nothing in it too, and is there for you to delete.
  untouched || (asked === "" && !drawn && of === null && problem === null);

/** How far a draft has come, as its row and its card say it. */
export function draftSays({ drawn, of, problem }: TemplateDraft): string {
  if (problem) return problemText(problem);
  if (of) return "A change, not saved yet";
  return drawn ? "Drawn · no shelf yet" : "Described, nothing drawn yet";
}

/** When a draft last changed: "changed 2 min ago". */
export const changedAgo = ({ changed }: TemplateDraft, now: number): string =>
  `changed ${agoOf(Math.max(0, now - changed))}`;
/** The same as a list's column says it: "2 min". */
export const changedCell = ({ changed }: TemplateDraft, now: number): string =>
  agoOf(Math.max(0, now - changed)).replace(/^just | ago$/g, "");

/** The drafts that hold every word of `query`, in their title or in what you asked for. */
export function draftsShown(drafts: readonly TemplateDraft[], query: string): TemplateDraft[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return drafts.filter((d) =>
    words.every((word) => d.asked.toLowerCase().includes(word) || fuzzyMatches(word, draftTitle(d))),
  );
}

/** Your drafts as main lists them, read again whenever one changes; null until the first read. */
export function useDrafts(bridge: TemplateDraftsBridge) {
  const [drafts, setDrafts] = useState<TemplateDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    () =>
      bridge.list().then(
        (all) => {
          setDrafts(all);
          setError(null);
        },
        (err: unknown) => setError(`Couldn't read your drafts: ${errorText(err)}`),
      ),
    [bridge],
  );
  useEffect(() => {
    void read();
    return bridge.onChange(() => void read());
  }, [bridge, read]);
  return { drafts, error, read };
}

/** What a draft has drawn, or why that couldn't be read. */
export type Drew = DraftDrawn | { error: string };

/**
 * What each of `drafts` has drawn, by its id, read again once it changed: until then it is what was drawn before, so
 * that a picture Claude works on doesn't blink. None for one that is read for the first time.
 */
export function useDrawn(bridge: TemplateDraftsBridge, drafts: readonly TemplateDraft[]): ReadonlyMap<string, Drew> {
  const asked = useRef(new Map<string, number>());
  const [drawn, setDrawn] = useState<ReadonlyMap<string, Drew>>(new Map());
  const wanted = drafts.map((d) => `${d.id} ${d.changed}`).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `wanted` says which drafts these are, as each last changed.
  useEffect(() => {
    for (const { id, changed } of drafts) {
      if (asked.current.get(id) === changed) continue;
      asked.current.set(id, changed);
      void bridge
        .read(id)
        .catch((err: unknown): Drew => ({ error: `Couldn't read the draft: ${errorText(err)}` }))
        .then((got) => {
          // A later change was asked for meanwhile, and its answer is the one that counts.
          if (asked.current.get(id) === changed) setDrawn((was) => new Map(was).set(id, got));
        });
    }
  }, [bridge, wanted]);
  return drawn;
}
