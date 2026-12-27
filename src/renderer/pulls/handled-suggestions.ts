// Which of Claude's suggested comments you already added or discarded (plan M3 T4b), per pull request and push, kept
// in the page's own storage beside your drafts so an added one doesn't come back as a suggestion after a reload.

import type { SuggestedComment } from "@moonvane/azure-devops/protocol";

const STORE = "kladler.pullSuggestions";

/** A comment Claude suggested in the conversation, and the commit its line is in; null when its answer named none. */
export type AskedComment = SuggestedComment & { head: string | null };

/** A suggestion's identity within one push's first read. */
export const suggestionKey = (c: SuggestedComment) => `${c.path}:${c.line}:${c.text}`;

/** Kept beside a suggestion's own key once it was discarded rather than added. */
export const discardedKey = (c: SuggestedComment) => `discarded ${suggestionKey(c)}`;

function readAll(): Record<string, string[]> {
  const text = localStorage.getItem(STORE);
  if (text === null) return {};
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null)
    throw new Error("The handled suggestions aren't a list by pull request");
  const all: Record<string, string[]> = {};
  for (const [key, list] of Object.entries(data)) {
    if (Array.isArray(list)) all[key] = list.filter((k): k is string => typeof k === "string");
  }
  return all;
}

/** The suggestions handled on one pull request at one push. */
export function readHandled(at: string): Set<string> {
  return new Set(readAll()[at] ?? []);
}

/** Keeps them; a pull request's other pushes are forgotten, since their reads are gone too. */
export function writeHandled(at: string, handled: Set<string>): void {
  const pull = at.slice(0, at.lastIndexOf("@"));
  const all = Object.fromEntries(Object.entries(readAll()).filter(([key]) => !key.startsWith(`${pull}@`)));
  all[at] = [...handled];
  localStorage.setItem(STORE, JSON.stringify(all));
}
